// 時程項目的編輯模型（純函式）：表單 ⇄ tasks 資料列、日期互動、排序、層級選項。
// 日期規則：任務／階段的起日、終點一定落在工作日；長度以工作日計（含起訖日）。里程碑只有一個日期。
import { snapForward, snapBackward, endFromStart, durationFromRange } from './dates.js';
import { normalizeTask, buildRows } from './tree.js';

export const KIND_LABEL = { task: '任務', milestone: '里程碑', phase: '階段' };

/** 新增項目的預設值：類型＝任務、內部（客戶不可見）、起日＝今天起第一個工作日、長度 1 個工作日。 */
export function newForm({ today, cal, parentId = '' }) {
  const start = snapForward(today, cal);
  return {
    id: '', kind: 'task', name: '', description: '', start, duration: 1, end: start,
    parentId, pic: '', progress: 0, isInternal: true, url: '',
  };
}

/** 既有項目（tasks 狀態裡的一列）→ 表單。長度依起訖日重算，日期才是真值。 */
export function formFromTask(t, cal) {
  const n = normalizeTask(t);
  const dated = n.start && n.end;
  let duration = '';
  if (n.kind !== 'milestone') {
    if (dated) duration = durationFromRange(n.start, n.end, cal);
    else if (Number.isInteger(t.duration_wd)) duration = t.duration_wd;
  }
  return {
    id: t.id, kind: n.kind, name: t.name || '', description: t.description || '',
    start: n.start || '', duration, end: n.end || '',
    parentId: t.parent_id || '', pic: t.pic || '', progress: n.progress,
    isInternal: t.is_internal ?? true, url: t.url || '',
  };
}

/** 改類型。里程碑只留一個日期；從里程碑改成任務／階段時長度預設 1。 */
export function applyKind(form, kind) {
  const f = { ...form, kind };
  if (kind === 'milestone') { f.end = f.start; f.duration = ''; return f; }
  if (form.kind === 'milestone') { f.duration = f.start ? 1 : ''; f.end = f.start; }
  return f;
}

/**
 * 日期欄位互動。field = 'start' | 'duration' | 'end'。
 * 回傳 { form, notice }；notice 是要顯示給使用者的調整說明（例如起日不是工作日而順延）。
 */
export function applyDateEdit(form, field, value, cal) {
  const f = { ...form };
  let notice = '';

  if (f.kind === 'milestone') {
    f.start = value; f.end = value;
    if (value && !cal.isWorkday(value)) notice = `${value} 不是工作日`;
    return { form: f, notice };
  }

  if (field === 'duration') {
    if (value === '' || value == null) { f.duration = ''; return { form: f, notice }; }
    const d = Number(value);
    if (!Number.isInteger(d) || d < 1) return { form, notice };
    f.duration = d;
    if (f.start) f.end = endFromStart(f.start, d, cal).end;
    return { form: f, notice };
  }

  if (field === 'start') {
    f.start = value;
    if (!value) { f.end = ''; return { form: f, notice }; }
    const snapped = snapForward(value, cal);
    if (snapped !== value) { notice = `起日 ${value} 不是工作日，已順延到 ${snapped}`; f.start = snapped; }
    const d = Number.isInteger(f.duration) && f.duration >= 1 ? f.duration : 1;
    f.duration = d;
    f.end = endFromStart(f.start, d, cal).end;
    return { form: f, notice };
  }

  // field === 'end'
  if (!value) { f.end = ''; return { form: f, notice }; }
  if (!f.start) {
    f.start = snapBackward(value, cal); f.end = f.start; f.duration = 1;
    if (f.start !== value) notice = `終點 ${value} 不是工作日，已改為 ${f.start}`;
    return { form: f, notice };
  }
  let e = value;
  if (e < f.start) { e = f.start; notice = '終點不能早於起日，已改成起日'; }
  const snapped = snapBackward(e, cal);
  if (snapped !== e) { notice = `終點 ${e} 不是工作日，已改為 ${snapped}`; e = snapped; }
  f.end = e;
  f.duration = durationFromRange(f.start, e, cal);
  return { form: f, notice };
}

/** 存檔前檢查；回傳錯誤訊息，沒問題回傳空字串。 */
export function validateForm(form) {
  if (!form.name.trim()) return '請輸入名稱';
  if (form.kind !== 'milestone' && form.start && form.end && form.end < form.start) return '終點不能早於起日';
  return '';
}

/**
 * 表單 → tasks 資料列。日期仍放在舊欄位：里程碑用 deadline，任務／階段用 period_start／period_end，
 * 所以行事曆、推播不用改。進度 100 = 已完成。
 */
export function buildDbRow(form, { projectId, sortOrder, id }) {
  const milestone = form.kind === 'milestone';
  const progress = Math.max(0, Math.min(100, Math.round(Number(form.progress) || 0)));
  return {
    id,
    project_id: projectId,
    name: form.name.trim(),
    description: form.description || '',
    type: milestone ? 'deadline' : 'period',
    deadline: milestone ? form.start || null : null,
    period_start: milestone ? null : form.start || null,
    period_end: milestone ? null : form.end || form.start || null,
    url: form.url || '',
    is_internal: !!form.isInternal,
    completed: progress >= 100,
    kind: form.kind,
    parent_id: form.parentId || null,
    sort_order: sortOrder,
    pic: form.pic.trim() || null,
    progress,
    duration_wd: milestone || form.duration === '' ? null : form.duration,
    start_constraint: 'auto',
  };
}

/** 資料列 → 畫面狀態用的任務物件（App 載入時的格式：日期空值用空字串）。 */
export function toStateTask(row) {
  return {
    ...row,
    description: row.description || '',
    deadline: row.deadline || '',
    period_start: row.period_start || '',
    period_end: row.period_end || '',
    url: row.url || '',
    pic: row.pic || '',
  };
}

/** 某項目底下所有後代的 id（含間接）。 */
export function descendantIds(items, id) {
  const kids = new Map();
  for (const it of items) {
    const k = it.parentId || '';
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k).push(it.id);
  }
  const out = new Set();
  const stack = [...(kids.get(id) ?? [])];
  while (stack.length) {
    const c = stack.pop();
    if (out.has(c)) continue;
    out.add(c);
    stack.push(...(kids.get(c) ?? []));
  }
  return out;
}

/** 「上層項目」下拉選項：依顯示順序、帶縮排；排除自己與自己的後代（避免循環）。 */
export function parentOptions(items, excludeId) {
  const banned = excludeId ? descendantIds(items, excludeId) : new Set();
  if (excludeId) banned.add(excludeId);
  return buildRows(items)
    .filter((r) => !banned.has(r.item.id))
    .map((r) => ({ id: r.item.id, label: `${'　'.repeat(r.depth)}${r.item.name}` }));
}

/** 新增項目的 sort_order：同一層最後一個 + 10。 */
export function nextSortOrder(items, parentId) {
  const key = parentId || '';
  const sibs = items.filter((i) => (i.parentId || '') === key);
  return sibs.length ? Math.max(...sibs.map((i) => i.sortOrder)) + 10 : 10;
}

/**
 * 同層上移／下移一格。回傳需要寫入的 [{ id, sort_order }]（整層重新編號為 10, 20, …，只回傳有變動的）。
 * dir = -1 上移、+1 下移；已在邊界回傳空陣列。
 */
export function moveSibling(items, id, dir) {
  const me = items.find((i) => i.id === id);
  if (!me) return [];
  const key = me.parentId || '';
  const order = buildRows(items).map((r) => r.item).filter((i) => (i.parentId || '') === key).map((i) => i.id);
  const idx = order.indexOf(id);
  const to = idx + dir;
  if (idx < 0 || to < 0 || to >= order.length) return [];
  [order[idx], order[to]] = [order[to], order[idx]];
  const byId = new Map(items.map((i) => [i.id, i]));
  return order
    .map((oid, i) => ({ id: oid, sort_order: (i + 1) * 10 }))
    .filter((u) => byId.get(u.id).sortOrder !== u.sort_order);
}
