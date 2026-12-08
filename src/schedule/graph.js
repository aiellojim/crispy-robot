// 任務相依（Phase 2）：純函式、無相依；時程分頁的編輯視窗、箭頭、之後的順延都用同一份規則。
//
// 相依只有 FS（Finish-to-Start）：後續項目要等前置項目完成才能開始。
//   後續最早可開始日 = 前置終點之後第 (1 + lag) 個工作日（見 dates.fsEarliestStart）；lag 可為負（提前）。
// 只允許任務與里程碑之間建立相依；階段的日期是彙總，不能當前置或後續（由編輯視窗擋）。
import { fsEarliestStart, toDayNumber, fromDayNumber, workdaysBetween } from './dates.js';
import { buildRows } from './tree.js';

/** task_dependencies 的一列 → 前端用的物件。 */
export function normalizeDep(r) {
  const lag = Math.trunc(Number(r.lag_wd));
  return { id: r.id, pred: r.predecessor_id, succ: r.successor_id, lag: Number.isFinite(lag) ? lag : 0, type: r.type || 'FS' };
}

const index = (deps, from, to) => {
  const m = new Map();
  for (const d of deps) {
    if (!m.has(d[from])) m.set(d[from], []);
    m.get(d[from]).push(d[to]);
  }
  return m;
};

function reach(deps, id, from, to) {
  const next = index(deps, from, to);
  const out = new Set();
  const stack = [...(next.get(id) ?? [])];
  while (stack.length) {
    const c = stack.pop();
    if (out.has(c)) continue;
    out.add(c);
    stack.push(...(next.get(c) ?? []));
  }
  out.delete(id);
  return out;
}

/** 所有下游：直接或間接要等 id 完成的項目（不含自己）。 */
export const downstreamIds = (deps, id) => reach(deps, id, 'pred', 'succ');
/** 所有上游：id 直接或間接要等的項目（不含自己）。 */
export const upstreamIds = (deps, id) => reach(deps, id, 'succ', 'pred');

/** 新增「pred → succ」會不會形成循環（含自己指向自己）。 */
export function wouldCycle(deps, pred, succ) {
  if (pred === succ) return true;
  return downstreamIds(deps, succ).has(pred);
}

/**
 * 逐條相依檢查日期。rowById：id → { start, end }（時程列，階段已彙總）。
 * 回傳每條 { dep, status, earliest, slipWd }：
 *   status：'ok' 符合／'violated' 後續起日早於最早可開始日／'unknown' 前置或後續沒有日期，無法判斷
 *   earliest：後續最早可開始日（unknown 時為 null）
 *   slipWd：違反時，後續起日比最早可開始日早幾個工作日（ok 為 0）
 */
export function evaluateDeps({ deps, rowById, cal }) {
  return deps.map((dep) => {
    const p = rowById.get(dep.pred), s = rowById.get(dep.succ);
    if (!p?.end || !s?.start) return { dep, status: 'unknown', earliest: null, slipWd: 0 };
    const earliest = fsEarliestStart(p.end, dep.lag, cal);
    if (s.start >= earliest) return { dep, status: 'ok', earliest, slipWd: 0 };
    const slipWd = workdaysBetween(s.start, fromDayNumber(toDayNumber(earliest) - 1), cal);
    return { dep, status: 'violated', earliest, slipWd };
  });
}

/**
 * 某個後續項目在所有前置之下的最早可開始日（取最晚的那個）；沒有前置或前置都沒日期回傳 null。
 * preds：[{ pred, lag }]，endOf(id) 回傳前置終點（可能為空）。
 */
export function earliestStartFor(preds, endOf, cal) {
  let best = null;
  for (const p of preds) {
    const end = endOf(p.pred);
    if (!end) continue;
    const e = fsEarliestStart(end, p.lag, cal);
    if (!best || e > best) best = e;
  }
  return best;
}

/**
 * 編輯某項目的前置任務後，與資料庫現況的差異。
 * existing：這個後續項目目前的相依列（normalizeDep 後）；desired：[{ pred, lag }]。
 * 回傳 { remove: [dep id], add: [{ pred, lag }], update: [{ id, lag }] }。
 */
export function diffDeps(existing, desired) {
  const want = new Map(desired.map((d) => [d.pred, d.lag]));
  const have = new Map(existing.map((d) => [d.pred, d]));
  return {
    remove: existing.filter((d) => !want.has(d.pred)).map((d) => d.id),
    add: desired.filter((d) => !have.has(d.pred)).map((d) => ({ pred: d.pred, lag: d.lag })),
    update: existing.filter((d) => want.has(d.pred) && want.get(d.pred) !== d.lag).map((d) => ({ id: d.id, lag: want.get(d.pred) })),
  };
}

/**
 * 「前置任務」下拉選項：依顯示順序、帶縮排。
 * 排除自己、階段、自己的下游（選了會形成循環）。
 */
export function predOptions(items, deps, selfId) {
  const banned = selfId ? downstreamIds(deps, selfId) : new Set();
  if (selfId) banned.add(selfId);
  return buildRows(items)
    .filter((r) => r.item.kind !== 'phase' && !banned.has(r.item.id))
    .map((r) => ({ id: r.item.id, name: r.item.name, depth: r.depth, start: r.start, end: r.end }));
}

/**
 * 存檔前檢查前置任務清單；回傳錯誤訊息，沒問題回傳空字串。
 * deps：目前全部相依；selfId：正在編輯的項目（新增時為空字串）。
 */
export function validatePreds({ preds, deps, selfId, kind, items }) {
  if (kind === 'phase') {
    if (preds.length) return '階段不能設定前置任務，請先移除';
    if (selfId && deps.some((d) => d.pred === selfId)) return '這個項目是其他項目的前置任務，不能改成階段';
    return '';
  }
  const byId = new Map(items.map((i) => [i.id, i]));
  const seen = new Set();
  // 檢查循環時，這個項目自己原有的前置先拿掉（它們即將被新的清單取代）
  const rest = deps.filter((d) => d.succ !== selfId);
  for (const p of preds) {
    if (!p.pred) return '有一列前置任務還沒選，請選擇或移除';
    if (p.pred === selfId) return '項目不能是自己的前置任務';
    if (!Number.isInteger(p.lag)) return '延遲的工作日數必須是整數';
    if (seen.has(p.pred)) return `「${byId.get(p.pred)?.name ?? '前置任務'}」重複了`;
    seen.add(p.pred);
    if (byId.get(p.pred)?.kind === 'phase') return '階段不能當前置任務';
    if (selfId && wouldCycle(rest, p.pred, selfId)) return `「${byId.get(p.pred)?.name ?? '前置任務'}」在這個項目的後面（直接或間接要等它），設為前置會形成循環`;
  }
  return '';
}
