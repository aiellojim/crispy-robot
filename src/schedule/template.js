// 標準範本引擎（Phase 3a）。純函式、無 UI、無資料庫；3b 的「套用範本」畫面與 RPC 只負責呼叫與寫入。
//
// 範本檔（src/schedule/templates/*.json）的結構：
//   { id, name, version, kickoffId, goLiveId,
//     stages: [{ name, customerVisible }],                      // 階段順序與預設可見性（沒列的階段預設可見）
//     items:  [{ id, module, stage, name, kind: 'task'|'milestone', days, preds: [{ ref, lag }],
//                owner, customerVisible, condition, note }] }
//   - ref 可以是項目編號，也可以是階段名稱（= 該階段的全部項目做完）；lag 是工作日（FS，0 = 前置完成的下一個工作日）。
//   - module：「核心」一律納入；產品代碼（ACA、AVA…）在專案選了該產品時納入；「串接-PBX」在專案選了 PBX 串接時納入。
//
// 展開規則：
//   - 多份範本合併時，相同 id 視為同一個項目（共用的啟動、上線里程碑只會出現一次）；同 id 但名稱、類型、天數不同 → 報錯。
//   - 沒被選到的模組整個略過。若有項目的前置落在被略過的模組，前置「接力」：改接被略過項目自己的前置（延遲相加），
//     所以少了 PBX 串接時，原本接在串接之後的項目會改接在串接的前置之後，而不是掉到專案起點。
//   - 階段名稱當前置時展開成該階段（已納入）的所有項目；階段本身不能有前置、也不會出現在相依表（3b 只寫項目間的相依）。
//
// 排程（日期運算一律用 dates.js，與時程頁、順延 RPC 同一份規則）：
//   - scheduleForward：給 kick-off 日 → 每項最早日期、最早上線日、關鍵路徑（浮動 0 個工作日）。沒有前置的項目都從 kick-off 起算。
//   - scheduleBackward：給上線日 → 每項最晚日期、最晚 kick-off；與「最早可開始日」比較得到可行性與不足的工作日數。
//   - 里程碑佔一個工作日（起訖同日）；FS 的後續從前置完成的下一個工作日起算，所以兩個相鄰里程碑會差一個工作日。

import { waitingOnFromOwner } from '../../supabase/functions/_shared/health.js';

import {
  addWorkdays, endFromStart, fsEarliestStart, snapBackward, snapForward, startFromEnd, workdaysBetween,
} from './dates.js';

const KINDS = new Set(['task', 'milestone']);

/* ───────────────────────── 驗證 ───────────────────────── */

/** 解析前置參照：項目編號優先、其次階段名稱；兩者都有或都沒有就是錯。 */
function indexTemplate(tpl) {
  const byId = new Map();
  const stageMembers = new Map();
  for (const it of tpl.items ?? []) {
    byId.set(it.id, it);
    if (!stageMembers.has(it.stage)) stageMembers.set(it.stage, []);
    stageMembers.get(it.stage).push(it.id);
  }
  return { byId, stageMembers };
}

/**
 * 檢查單一範本。回傳 { errors: string[], warnings: string[] }；有 errors 就不該拿去排程。
 * 檢查：id 唯一、類型與天數、前置參照存在且不含糊、不指向自己、無循環、kickoff／goLive、階段的列是否連在一起。
 */
export function validateTemplate(tpl) {
  const errors = [], warnings = [];
  const items = tpl?.items ?? [];
  if (!items.length) { errors.push('範本沒有任何項目'); return { errors, warnings }; }

  const seen = new Set();
  for (const it of items) {
    if (!it.id) errors.push('有項目沒有編號');
    else if (seen.has(it.id)) errors.push(`編號重複：${it.id}`);
    seen.add(it.id);
    if (!KINDS.has(it.kind)) errors.push(`${it.id}：類型必須是 task 或 milestone`);
    if (!it.name) errors.push(`${it.id}：沒有名稱`);
    if (!it.stage) errors.push(`${it.id}：沒有階段`);
    if (!it.module) errors.push(`${it.id}：沒有模組`);
    if (it.kind === 'task' && !(Number.isInteger(it.days) && it.days >= 1)) errors.push(`${it.id}：任務的工作日數必須是 ≥1 的整數`);
    if (it.kind === 'milestone' && it.days != null) errors.push(`${it.id}：里程碑不填工作日數`);
    if (it.condition) warnings.push(`${it.id}：適用條件「${it.condition}」目前不會被引擎判讀，這個項目一律納入`);
  }

  const { byId, stageMembers } = indexTemplate(tpl);
  for (const [name] of stageMembers) {
    if (byId.has(name)) errors.push(`階段名稱與項目編號相同：${name}（前置參照會含糊）`);
  }
  // 前置參照
  for (const it of items) {
    for (const p of it.preds ?? []) {
      if (!Number.isInteger(p.lag)) errors.push(`${it.id}：前置「${p.ref}」的延遲必須是整數`);
      const members = byId.has(p.ref) ? [p.ref] : stageMembers.get(p.ref);
      if (!members) { errors.push(`${it.id}：前置「${p.ref}」不是任何項目編號或階段名稱`); continue; }
      if (members.includes(it.id)) errors.push(`${it.id}：前置不可以是自己或自己所在的階段（${p.ref}）`);
    }
  }
  // 循環（以展開後的項目圖檢查）
  if (!errors.length) {
    const edges = new Map(items.map((i) => [i.id, []]));
    for (const it of items) for (const p of it.preds ?? []) {
      for (const m of byId.has(p.ref) ? [p.ref] : stageMembers.get(p.ref)) edges.get(m).push(it.id);
    }
    const state = new Map(); // 1 = 走訪中、2 = 完成
    const dfs = (id, path) => {
      state.set(id, 1);
      for (const nx of edges.get(id)) {
        if (state.get(nx) === 1) { errors.push(`相依有循環：${[...path, id, nx].join(' → ')}`); return; }
        if (!state.get(nx)) dfs(nx, [...path, id]);
        if (errors.length) return;
      }
      state.set(id, 2);
    };
    for (const it of items) if (!state.get(it.id) && !errors.length) dfs(it.id, []);
  }
  // kickoff / goLive
  for (const key of ['kickoffId', 'goLiveId']) {
    const it = byId.get(tpl[key]);
    if (!it) errors.push(`${key} 指向不存在的項目：${tpl[key]}`);
    else if (it.kind !== 'milestone') errors.push(`${key} 必須是里程碑：${tpl[key]}`);
  }
  // 階段的列要連在一起（排序以階段第一次出現為準，分散會讓階段順序難預期）
  const order = [];
  for (const it of items) if (order[order.length - 1] !== it.stage) order.push(it.stage);
  if (order.length !== new Set(order).size) warnings.push('同一個階段的列沒有排在一起，階段順序以第一次出現為準');
  return { errors, warnings };
}

/* ───────────────────────── 展開 ───────────────────────── */

/** 這個模組是否被專案選到。核心一律納入；產品代碼比對 selection.products；「串接-X」比對 selection.integrations。 */
export function moduleSelected(module, selection = {}) {
  const up = (a) => new Set((a ?? []).map((x) => String(x).trim().toUpperCase()));
  const products = up(selection.products), integrations = up(selection.integrations);
  const m = String(module).trim();
  if (m === '核心') return true;
  const mm = /^串接[-－—]\s*(.+)$/.exec(m);
  if (mm) return integrations.has(mm[1].trim().toUpperCase());
  return products.has(m.toUpperCase());
}

/**
 * 合併一或多份範本並依專案選擇展開。
 * @param {object[]} templates  範本（已通過 validateTemplate）
 * @param {{products?:string[], integrations?:string[]}} selection
 * @returns {{ items, stages, kickoffId, goLiveId, warnings }}
 *   items：[{ id, module, stage, name, kind, days, preds:[{pred, lag}], owner, customerVisible, note }]（已納入、前置已展開並接力）
 */
export function expandTemplates(templates, selection = {}) {
  const tpls = Array.isArray(templates) ? templates : [templates];
  const warnings = [];

  // 合併：相同 id 是同一個項目
  const all = new Map(); // id → { ...item, rawPreds }
  const stageVis = new Map();
  for (const tpl of tpls) {
    const { errors } = validateTemplate(tpl);
    if (errors.length) throw new Error(`範本「${tpl.id}」無效：${errors[0]}`);
    for (const s of tpl.stages ?? []) if (!stageVis.has(s.name)) stageVis.set(s.name, s.customerVisible !== false);
    for (const it of tpl.items) {
      const prev = all.get(it.id);
      if (!prev) { all.set(it.id, { ...it, rawPreds: [...(it.preds ?? [])] }); continue; }
      if (prev.name !== it.name || prev.kind !== it.kind || prev.days !== it.days || prev.stage !== it.stage) {
        throw new Error(`範本之間的共用項目 ${it.id} 內容不一致（名稱、類型、天數或階段不同）`);
      }
      for (const p of it.preds ?? []) {
        if (!prev.rawPreds.some((q) => q.ref === p.ref && q.lag === p.lag)) prev.rawPreds.push(p);
      }
    }
  }
  const kickoffId = tpls[0].kickoffId, goLiveId = tpls[0].goLiveId;
  for (const t of tpls) {
    if (t.kickoffId !== kickoffId || t.goLiveId !== goLiveId) throw new Error('合併的範本必須使用相同的 kickoffId／goLiveId');
  }

  const included = new Set([...all.values()].filter((it) => moduleSelected(it.module, selection)).map((it) => it.id));
  if (!included.has(kickoffId) || !included.has(goLiveId)) throw new Error('kickoff 與 goLive 里程碑必須屬於「核心」模組（或一定會被選到的模組）');

  const stageMembersAll = new Map();
  for (const it of all.values()) {
    if (!stageMembersAll.has(it.stage)) stageMembersAll.set(it.stage, []);
    stageMembersAll.get(it.stage).push(it.id);
  }

  // 把參照展開成「已納入」的前置；被略過的項目改接它自己的前置（延遲相加）
  const resolve = (ref, lag, guard) => {
    const members = all.has(ref) ? [ref] : stageMembersAll.get(ref) ?? [];
    const out = [];
    for (const m of members) {
      if (included.has(m)) { out.push({ pred: m, lag }); continue; }
      if (guard.has(m)) continue;
      const g = new Set(guard).add(m);
      for (const p of all.get(m).rawPreds) out.push(...resolve(p.ref, lag + p.lag, g));
    }
    return out;
  };

  const items = [];
  for (const it of all.values()) {
    if (!included.has(it.id)) continue;
    const byPred = new Map();
    for (const p of it.rawPreds) {
      for (const r of resolve(p.ref, p.lag, new Set())) {
        if (r.pred === it.id) continue;
        const cur = byPred.get(r.pred);
        if (cur === undefined || r.lag > cur) byPred.set(r.pred, r.lag);
      }
    }
    const preds = [...byPred].map(([pred, lag]) => ({ pred, lag }));
    if (it.rawPreds.length && !preds.length) warnings.push({ code: 'anchor-lost', id: it.id, message: `${it.id}「${it.name}」的前置都在未選到的模組，改從專案起點起算` });
    items.push({
      id: it.id, module: it.module, stage: it.stage, name: it.name, kind: it.kind, days: it.days,
      preds, owner: it.owner ?? '', customerVisible: it.customerVisible !== false, note: it.note ?? '',
      waitingOn: it.waitingOn ?? waitingOnFromOwner(it.owner) ?? '',
    });
  }
  // 階段順序：以第一次出現為準
  const stageOrder = [];
  for (const it of items) if (!stageOrder.includes(it.stage)) stageOrder.push(it.stage);
  const stages = stageOrder.map((name) => ({ name, customerVisible: stageVis.get(name) ?? true }));
  return { items, stages, kickoffId, goLiveId, warnings };
}

/* ───────────────────────── 排程 ───────────────────────── */

/** 穩定的拓樸排序（同層依輸入順序）。有循環時丟錯。 */
function topoOrder(items) {
  const idx = new Map(items.map((it, i) => [it.id, i]));
  const indeg = new Map(items.map((it) => [it.id, 0]));
  const succ = new Map(items.map((it) => [it.id, []]));
  for (const it of items) for (const p of it.preds) {
    if (!idx.has(p.pred)) throw new Error(`${it.id} 的前置 ${p.pred} 不在項目清單裡`);
    indeg.set(it.id, indeg.get(it.id) + 1);
    succ.get(p.pred).push(it.id);
  }
  const ready = items.filter((it) => indeg.get(it.id) === 0).map((it) => it.id);
  const order = [];
  while (ready.length) {
    ready.sort((a, b) => idx.get(a) - idx.get(b));
    const id = ready.shift();
    order.push(id);
    for (const s of succ.get(id)) {
      indeg.set(s, indeg.get(s) - 1);
      if (indeg.get(s) === 0) ready.push(s);
    }
  }
  if (order.length !== items.length) throw new Error('相依有循環，無法排程');
  return { order, succ };
}

const dur = (it) => (it.kind === 'milestone' ? 0 : it.days);

/**
 * 正推：從 kick-off 日往後排。
 * @returns {{ byId: Map<string,{start,end}>, kickoff, finish, totalWd, slack: Map<string,number>, critical: Set<string> }}
 *   finish = goLive 項目的完成日（最早上線日）；totalWd = 從 kick-off 到上線的工作日數（含兩端）；
 *   slack = 每項可延後的工作日數（不影響上線日）；critical = slack 為 0 的項目。
 */
export function scheduleForward({ items, kickoffId, goLiveId, kickoff, cal }) {
  const { order } = topoOrder(items);
  const byItem = new Map(items.map((it) => [it.id, it]));
  const k = snapForward(kickoff, cal);
  const byId = new Map();
  for (const id of order) {
    const it = byItem.get(id);
    let start = k;
    for (const p of it.preds) {
      const e = fsEarliestStart(byId.get(p.pred).end, p.lag, cal);
      if (e > start) start = e;
    }
    byId.set(id, endFromStart(start, dur(it), cal));
  }
  const finish = byId.get(goLiveId).end;
  const totalWd = workdaysBetween(byId.get(kickoffId).start, finish, cal);
  // 浮動：用同一個完成日倒推，比較最晚與最早起日
  const late = latestDates({ items, order, goLiveEnd: finish, cal });
  const slack = new Map();
  for (const id of order) {
    const a = byId.get(id).start, b = late.get(id).start;
    slack.set(id, b > a ? workdaysBetween(a, b, cal) - 1 : 0);
  }
  const critical = new Set([...slack].filter(([, v]) => v === 0).map(([id]) => id));
  return { byId, kickoff: byId.get(kickoffId).start, finish, totalWd, slack, critical };
}

/** 內部：給定上線完成日，倒推每項的最晚起訖（沒有後續的項目都對齊上線日）。 */
function latestDates({ items, order, goLiveEnd, cal }) {
  const byItem = new Map(items.map((it) => [it.id, it]));
  const succs = new Map(items.map((it) => [it.id, []]));
  for (const it of items) for (const p of it.preds) succs.get(p.pred).push({ id: it.id, lag: p.lag });
  const res = new Map();
  for (const id of [...order].reverse()) {
    const it = byItem.get(id);
    let end = goLiveEnd;
    for (const s of succs.get(id)) {
      const n = 1 + s.lag, sStart = res.get(s.id).start;
      const e = n === 0 ? sStart : addWorkdays(sStart, -n, cal); // 後續起日 = 前置完成日往後數 n 個工作日
      if (e < end) end = e;
    }
    res.set(id, startFromEnd(end, dur(it), cal));
  }
  return res;
}

/**
 * 倒推：從上線日往回排，得到每項的最晚日期與最晚 kick-off，並與 notBefore（通常是今天，或客戶最早能開始的日子）比較。
 * @returns {{ byId, goLive, latestKickoff, feasibility: { ok, notBefore, requiredWd, availableWd, shortfallWd } }}
 *   requiredWd = 從最晚 kick-off 到上線的工作日數；availableWd = 從 notBefore 到上線的工作日數；
 *   shortfallWd = 起點比 notBefore 早幾個工作日（ok 時為 0）。
 */
export function scheduleBackward({ items, goLiveId, goLive, notBefore, cal }) {
  const { order } = topoOrder(items);
  const goLiveEnd = snapBackward(goLive, cal);
  const byId = latestDates({ items, order, goLiveEnd, cal });
  // 沒有前置的項目都從 kick-off 起算，所以最晚 kick-off = 這些項目最晚起日的最小值
  let latestKickoff = null;
  for (const it of items) if (!it.preds.length) {
    const s = byId.get(it.id).start;
    if (!latestKickoff || s < latestKickoff) latestKickoff = s;
  }
  const nb = notBefore ? snapForward(notBefore, cal) : null;
  const requiredWd = workdaysBetween(latestKickoff, goLiveEnd, cal);
  const availableWd = nb && nb <= goLiveEnd ? workdaysBetween(nb, goLiveEnd, cal) : 0;
  const ok = !nb || latestKickoff >= nb;
  const shortfallWd = ok ? 0 : workdaysBetween(latestKickoff, nb, cal) - 1;
  return {
    byId, goLive: byId.get(goLiveId).end, latestKickoff,
    feasibility: { ok, notBefore: nb, requiredWd, availableWd, shortfallWd },
  };
}

/* ───────────────────────── 輸出給 3b ───────────────────────── */

/**
 * 把展開＋排程結果整理成「要寫進 tasks／task_dependencies 的計畫」。
 * rows 的欄位與時程編輯表單（taskModel 的 form）一致，3b 用 buildDbRow 轉成資料列即可：
 *   階段（kind 'phase'）不帶日期，由底下項目彙總；階段的客戶可見來自範本的階段設定（預設可見）。
 *   key：階段是 `stage:<名稱>`，項目是範本編號；parentKey 指向階段的 key；sortOrder 在同層內由 1 起算。
 */
export function toTaskRows({ items, stages }, dates) {
  const rows = [];
  stages.forEach((st, si) => {
    rows.push({
      key: `stage:${st.name}`, kind: 'phase', name: st.name, start: '', end: '', duration: '',
      parentKey: null, pic: '', isInternal: !st.customerVisible, description: '', url: '', progress: 0, sortOrder: si + 1,
    });
  });
  const counter = new Map();
  for (const it of items) {
    const d = dates.get(it.id);
    const n = (counter.get(it.stage) ?? 0) + 1;
    counter.set(it.stage, n);
    rows.push({
      key: it.id, templateId: it.id, kind: it.kind, name: it.name,
      start: d.start, end: d.end, duration: it.kind === 'milestone' ? '' : it.days,
      parentKey: `stage:${it.stage}`, pic: it.owner, isInternal: !it.customerVisible,
      description: '', url: '', progress: 0, sortOrder: n, waitingOn: it.waitingOn,
    });
  }
  const deps = [];
  for (const it of items) for (const p of it.preds) deps.push({ pred: p.pred, succ: it.id, lag: p.lag });
  return { rows, deps };
}

/**
 * 一次完成：展開 → 排程 → 整理。
 * mode 'forward'：需要 kickoff；mode 'backward'：需要 goLive（可給 notBefore 做可行性檢查）。
 * 回傳 { mode, rows, deps, schedule, feasibility?, warnings }；warnings 含 anchor-lost 與日曆涵蓋年份不足。
 */
export function planTemplate({ templates, selection, mode, kickoff, goLive, notBefore, cal }) {
  const ex = expandTemplates(templates, selection);
  const warnings = [...ex.warnings];
  let schedule, dates, feasibility = null;
  if (mode === 'forward') {
    if (!kickoff) throw new Error('正推需要 kick-off 日');
    schedule = scheduleForward({ items: ex.items, kickoffId: ex.kickoffId, goLiveId: ex.goLiveId, kickoff, cal });
    dates = schedule.byId;
  } else if (mode === 'backward') {
    if (!goLive) throw new Error('倒推需要上線日');
    schedule = scheduleBackward({ items: ex.items, goLiveId: ex.goLiveId, goLive, notBefore, cal });
    dates = schedule.byId;
    feasibility = schedule.feasibility;
  } else throw new Error("mode 必須是 'forward' 或 'backward'");

  if (cal?.covers) {
    const bad = new Set();
    for (const d of dates.values()) for (const day of [d.start, d.end]) if (!cal.covers(day)) bad.add(+day.slice(0, 4));
    if (bad.size) warnings.push({ code: 'calendar-coverage', years: [...bad].sort(), message: `排程跨到沒有假日資料的年份（${[...bad].sort().join('、')}），這些年份只排除週末` });
  }
  const { rows, deps } = toTaskRows(ex, dates);
  return { mode, rows, deps, schedule, feasibility, warnings, stages: ex.stages, items: ex.items };
}
