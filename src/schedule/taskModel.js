// 時程項目的編輯模型（純函式）：表單 ⇄ tasks 資料列、日期互動、排序、層級選項。
// 日期規則：任務／階段的起日、終點一定落在工作日；長度以工作日計（含起訖日）。里程碑只有一個日期。
import {
  snapForward, snapBackward, endFromStart, durationFromRange, addWorkdays, workdaysBetween, toDayNumber, fromDayNumber,
} from './dates.js';
import { normalizeTask, buildRows } from './tree.js';

export const KIND_LABEL = { task: '任務', milestone: '里程碑', phase: '階段' };

/** 新增項目的預設值：類型＝任務、客戶可見（2026-12-09 起預設為是，內部項目要自己取消勾選）、起日＝今天起第一個工作日、長度 1 個工作日。 */
export function newForm({ today, cal, parentId = '' }) {
  const start = snapForward(today, cal);
  return {
    id: '', kind: 'task', name: '', description: '', start, duration: 1, end: start,
    parentId, pic: '', progress: 0, isInternal: false, url: '',
    waitingOn: '', waitingOnOrig: '', waitingSince: '',
    dflt: { start, duration: 1, end: start }, // 切到「階段」會清空日期；切回其他類型時還原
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
    waitingOn: t.waiting_on || '', waitingOnOrig: t.waiting_on || '', waitingSince: t.waiting_since || '',
  };
}

/** 改類型。里程碑只留一個日期；從里程碑改成任務／階段時長度預設 1。 */
export function applyKind(form, kind) {
  const f = { ...form, kind };
  if (!form.id && kind === 'phase') { f.start = ''; f.duration = ''; f.end = ''; return f; } // 新階段預設不填日期，由底下項目彙總
  if (!form.id && form.kind === 'phase' && !f.start && form.dflt) {
    f.start = form.dflt.start; f.end = kind === 'milestone' ? form.dflt.start : form.dflt.end; f.duration = kind === 'milestone' ? '' : form.dflt.duration;
    return f;
  }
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
export function buildDbRow(form, { projectId, sortOrder, id, today = '' }) {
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
    // 「等誰」從沒設定過就不送這兩欄（upsert 不會動到既有值，資料庫還沒加欄位時也存得了）。
    // 換了對象、或範本預設值第一次被人存過，就從今天起算卡住天數；沒換就保留原本的起算日。
    ...(!form.waitingOn && !form.waitingOnOrig ? {} : {
      waiting_on: form.waitingOn || null,
      waiting_since: !form.waitingOn ? null
        : form.waitingOn !== (form.waitingOnOrig || '') || !form.waitingSince ? (today || null) : form.waitingSince,
    }),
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

// ─── 拖曳 ────────────────────────────────────────────────────────────
// 拖曳的移動量是「日曆天」（滑鼠移了幾格），落點再依拖曳方向對齊到工作日：
// 往後拖 → 對齊到之後最近的工作日；往前拖 → 之前最近的工作日。
// 任務／里程碑移動時，長度（工作日數）不變；階段移動時，底下所有有日期的項目平移相同的「工作日數」。

const addDays = (iso, n) => fromDayNumber(toDayNumber(iso) + n);

function wdShift(from, to, cal) {
  if (to === from) return 0;
  return to > from ? workdaysBetween(from, to, cal) - 1 : -(workdaysBetween(to, from, cal) - 1);
}

/**
 * 計算拖曳後各項目的新日期。
 * @param {object} a
 * @param {Array}  a.items   normalizeTask 後的項目
 * @param {Array}  a.rows    buildRows(items) 的結果（要用它的彙總日期，階段才有起訖）
 * @param {string} a.id      被拖的項目
 * @param {'move'|'start'|'end'} a.mode  整條移動／拖左端／拖右端（階段與里程碑只有 move）
 * @param {number} a.delta   移動的日曆天數（可為負）
 * @param {object} a.cal     buildCalendar 的結果
 * @returns {Array<{id, kind, start, end, duration}>} 要變動的項目；沒有變動回傳 []
 *   階段本身只有自己有日期（非彙總）時才會出現在結果裡。
 */
export function planDrag({ items, rows, id, mode, delta, cal }) {
  if (!delta) return [];
  const row = rows.find((r) => r.item.id === id);
  if (!row || !row.start || !row.end) return [];
  const it = row.item;
  const dir = delta > 0 ? 1 : -1;
  const snap = (iso) => (dir > 0 ? snapForward(iso, cal) : snapBackward(iso, cal));

  const asTask = (r2, start, end, duration) => ({ id: r2.item.id, kind: r2.item.kind, start, end, duration });
  const movedTask = (r2, shift) => {
    const dur = Math.max(1, durationFromRange(r2.item.start, r2.item.end, cal));
    const s = addWorkdays(r2.item.start, shift, cal);
    return asTask(r2, s, endFromStart(s, dur, cal).end, dur);
  };
  const keep = (entries) => entries.filter((e) => {
    const r2 = rows.find((r) => r.item.id === e.id);
    return !(r2.item.start === e.start && r2.item.end === e.end);
  });

  if (it.kind === 'milestone') {
    const d = snap(addDays(row.start, delta));
    return keep([{ id, kind: 'milestone', start: d, end: d, duration: null }]);
  }

  if (it.kind === 'phase') {
    const newStart = snap(addDays(row.start, delta));
    const shift = wdShift(row.start, newStart, cal);
    if (shift === 0) return [];
    const desc = descendantIds(items, id);
    const out = [];
    for (const r2 of rows) {
      if (r2.item.id !== id && !desc.has(r2.item.id)) continue;
      if (!r2.item.start || !r2.item.end) continue; // 彙總階段沒有自己的日期
      if (r2.item.kind === 'milestone') {
        const d = addWorkdays(r2.item.start, shift, cal);
        out.push({ id: r2.item.id, kind: 'milestone', start: d, end: d, duration: null });
      } else out.push(movedTask(r2, shift));
    }
    return keep(out);
  }

  // 任務
  const dur = Math.max(1, durationFromRange(row.start, row.end, cal));
  if (mode === 'start') {
    let s = snap(addDays(row.start, delta));
    const lastWd = snapBackward(row.end, cal);
    if (s > lastWd) s = lastWd;
    return keep([asTask(row, s, row.end, durationFromRange(s, row.end, cal))]);
  }
  if (mode === 'end') {
    let e = snap(addDays(row.end, delta));
    const firstWd = snapForward(row.start, cal);
    if (e < firstWd) e = firstWd;
    return keep([asTask(row, row.start, e, durationFromRange(row.start, e, cal))]);
  }
  const s = snap(addDays(row.start, delta));
  return keep([asTask(row, s, endFromStart(s, dur, cal).end, dur)]);
}

/** 拖曳結果 → tasks 資料列要更新的欄位（日期仍放舊欄位）。 */
export function patchOf(entry) {
  return entry.kind === 'milestone'
    ? { deadline: entry.start }
    : { period_start: entry.start, period_end: entry.end, duration_wd: entry.duration };
}

/** 目前 tasks 狀態裡某一列的「還原用」欄位（拖曳前的值）。 */
export function undoPatchOf(t, kind) {
  return kind === 'milestone'
    ? { deadline: t.deadline || null }
    : { period_start: t.period_start || null, period_end: t.period_end || null, duration_wd: t.duration_wd ?? null };
}

/** 資料列欄位 → 畫面狀態格式（日期空值用空字串，與 App 載入一致）。 */
export function statePatch(p) {
  const o = { ...p };
  for (const k of ['deadline', 'period_start', 'period_end']) if (k in o) o[k] = o[k] || '';
  return o;
}
