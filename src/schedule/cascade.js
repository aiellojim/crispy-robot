// 相依順延（Phase 2b）：純函式、無相依。
//
// 規則（FS＋lag，見 graph.js / dates.fsEarliestStart）：
//   使用者改了某些項目的日期後，沿著相依往下游走；下游項目若起日早於「所有前置之下的最早可開始日」，
//   就把它整個往後推到最早可開始日，工作日長度不變（跨週末、假日時終點會跟著算）。
//   只往後推，不會因為前置提早完成而把下游往前拉（客戶版時程的日期是人排的，不能被悄悄提前）。
//   不動的項目：使用者這次明確改的項目、已完成的項目（只回報「本來該推但已完成」）、沒有日期的項目、階段。
import { toDayNumber, fromDayNumber, workdaysBetween, endFromStart, durationFromRange } from './dates.js';
import { downstreamIds, earliestStartFor } from './graph.js';

/**
 * @param {object} a
 * @param {Array}  a.items    normalizeTask 後的項目（要有 id、name、kind、start、end、completed）
 * @param {Array}  a.deps     normalizeDep 後的相依
 * @param {Map}    a.changes  使用者這次明確改的項目：id → { start, end }（新日期）
 * @param {object} a.cal      buildCalendar 的結果
 * @returns {{ moves: Array, keptDone: Array, error: null|'cycle' }}
 *   moves：依套用順序（前置在前）的 { id, name, kind, from: {start,end}, to: {start,end}, duration, shiftWd }（duration：里程碑為 null）
 *   keptDone：已完成、日期早於最早可開始日但不移動的項目 { id, name, earliest }
 */
export function planCascade({ items, deps, changes, cal }) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const isNode = (id) => { const it = byId.get(id); return !!it && it.kind !== 'phase'; };
  const live = deps.filter((d) => isNode(d.pred) && isNode(d.succ));

  const reach = new Set();
  for (const id of changes.keys()) for (const d of downstreamIds(live, id)) reach.add(d);
  for (const id of changes.keys()) reach.delete(id); // 使用者明確改的不被推
  if (!reach.size) return { moves: [], keptDone: [], error: null };

  // 拓樸排序：前置都定案後才算後續（鑽石形的相依取最晚的前置）
  const indeg = new Map([...reach].map((id) => [id, 0]));
  for (const d of live) if (reach.has(d.succ) && reach.has(d.pred)) indeg.set(d.succ, indeg.get(d.succ) + 1);
  const pos = new Map(items.map((it, i) => [it.id, i]));
  const queue = [...reach].filter((id) => indeg.get(id) === 0);
  const order = [];
  while (queue.length) {
    queue.sort((x, y) => pos.get(x) - pos.get(y)); // 同時可算的項目依輸入順序，結果才穩定
    const id = queue.shift();
    order.push(id);
    for (const d of live) {
      if (d.pred !== id || !reach.has(d.succ)) continue;
      indeg.set(d.succ, indeg.get(d.succ) - 1);
      if (indeg.get(d.succ) === 0) queue.push(d.succ);
    }
  }
  if (order.length !== reach.size) return { moves: [], keptDone: [], error: 'cycle' };

  const cur = new Map(); // id → { start, end }：目前（含已套用的推移）日期
  const dates = (id) => cur.get(id) ?? changes.get(id) ?? (byId.get(id)?.start ? { start: byId.get(id).start, end: byId.get(id).end } : null);
  const moves = [], keptDone = [];
  for (const id of order) {
    const it = byId.get(id);
    if (!it.start || !it.end) continue;
    const preds = live.filter((d) => d.succ === id).map((d) => ({ pred: d.pred, lag: d.lag }));
    const earliest = earliestStartFor(preds, (p) => dates(p)?.end ?? null, cal);
    if (!earliest || it.start >= earliest) continue;
    if (it.completed) { keptDone.push({ id, name: it.name, earliest }); continue; }
    const dur = it.kind === 'milestone' ? 0 : Math.max(1, durationFromRange(it.start, it.end, cal));
    const to = it.kind === 'milestone' ? { start: earliest, end: earliest } : endFromStart(earliest, dur, cal);
    const shiftWd = workdaysBetween(fromDayNumber(toDayNumber(it.start) + 1), to.start, cal);
    cur.set(id, to);
    moves.push({ id, name: it.name, kind: it.kind, from: { start: it.start, end: it.end }, to, duration: dur || null, shiftWd });
  }
  return { moves, keptDone, error: null };
}
