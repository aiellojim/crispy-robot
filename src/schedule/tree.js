// 時程項目的整理：把 tasks 表的列轉成統一格式、依層級排序、算階段的彙總日期與狀態。
// 純函式、無相依，前端各處（時程分頁、之後的匯出）共用同一份規則。
//
// tasks 表的日期欄位沿用舊結構：milestone 用 deadline，task／phase 用 period_start／period_end。
// kind 欄位在舊程式（行事曆頁、舊版任務紀錄分頁）新增的列是 NULL，這裡依 type 推導：
//   type = 'period' → task；其餘 → milestone。

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = new Set(['task', 'milestone', 'phase']);

export const toIso = (v) => {
  if (typeof v !== 'string') return null;
  const s = v.slice(0, 10);
  return ISO.test(s) ? s : null;
};

export function kindOf(t) {
  if (KINDS.has(t.kind)) return t.kind;
  return t.type === 'period' ? 'task' : 'milestone';
}

/** tasks 表的一列 → 時程項目。日期不合法或缺漏時為 null（畫面標成「未排程」）。 */
export function normalizeTask(t) {
  const kind = kindOf(t);
  let start, end;
  if (kind === 'milestone') {
    start = end = toIso(t.deadline) ?? toIso(t.period_start) ?? null;
  } else {
    start = toIso(t.period_start) ?? toIso(t.deadline);
    end = toIso(t.period_end) ?? start;
    if (!start && end) start = end;
    if (start && end && end < start) end = start;
  }
  const completed = !!t.completed;
  const raw = Number(t.progress);
  // completed 是「完成」的唯一真值（舊版任務紀錄分頁也是這樣）；未完成時進度最多 99，避免兩邊對不上
  const progress = completed ? 100 : Number.isFinite(raw) ? Math.max(0, Math.min(99, Math.round(raw))) : 0;
  return {
    id: t.id,
    name: (t.name || '').trim() || '（未命名）',
    description: t.description || '',
    kind,
    start,
    end,
    parentId: t.parent_id ?? null,
    sortOrder: Number.isFinite(Number(t.sort_order)) ? Number(t.sort_order) : 0,
    pic: t.pic || '',
    progress,
    completed,
    isInternal: t.is_internal ?? true,
    url: t.url || '',
    derived: false,
  };
}

/**
 * 依層級攤平成顯示順序。
 * - 同層依 sortOrder，再依輸入順序（穩定）。
 * - parent 不存在（被刪或資料異常）就當成最上層，不讓項目消失。
 * - phase 若帶 fixedSpan（客戶版匯出用：起訖已由呼叫端算好），一律用自己的起訖，不再彙總。
 * - phase 底下只要有帶日期的後代，就以後代的最早起日／最晚終點彙總（rolled = true），忽略階段自己存的日期；
 *   底下沒有任何日期（或沒有子項目）時才用階段自己的日期。
 * - 父子循環（資料異常）不會無窮迴圈：每筆只會輸出一次，剩下的接在最後。
 */
export function buildRows(items) {
  const byId = new Map(items.map((it, i) => [it.id, { it, i }]));
  const kids = new Map();
  const roots = [];
  for (const { it, i } of byId.values()) {
    const parentOk = it.parentId && it.parentId !== it.id && byId.has(it.parentId);
    if (parentOk) {
      if (!kids.has(it.parentId)) kids.set(it.parentId, []);
      kids.get(it.parentId).push({ it, i });
    } else roots.push({ it, i });
  }
  const cmp = (a, b) => a.it.sortOrder - b.it.sortOrder || a.i - b.i;

  const rows = [];
  const seen = new Set();
  // 底下（不含自己）所有後代的最早起日／最晚終點
  const kidSpan = (id, guard) => {
    let s = null, e = null;
    for (const c of kids.get(id) ?? []) {
      const r = span(c.it.id, guard);
      if (r.s && (!s || r.s < s)) s = r.s;
      if (r.e && (!e || r.e > e)) e = r.e;
    }
    return { s, e };
  };
  // 此項目（含後代）的起訖；階段底下有日期時以底下為準
  const span = (id, guard = new Set()) => {
    if (guard.has(id)) return { s: null, e: null };
    guard.add(id);
    const it = byId.get(id).it;
    let { s, e } = kidSpan(id, guard);
    if (it.kind === 'phase' && !it.fixedSpan && s && e) return { s, e };
    if (it.start && (!s || it.start < s)) s = it.start;
    if (it.end && (!e || it.end > e)) e = it.end;
    return { s, e };
  };

  const walk = (list, depth) => {
    for (const { it } of [...list].sort(cmp)) {
      if (seen.has(it.id)) continue;
      seen.add(it.id);
      const children = kids.get(it.id) ?? [];
      let start = it.start, end = it.end, rolled = false;
      if (it.kind === 'phase' && children.length && !it.fixedSpan) {
        const r = kidSpan(it.id, new Set([it.id]));
        if (r.s && r.e) { start = r.s; end = r.e; rolled = true; }
      }
      rows.push({ item: it, depth, hasChildren: children.length > 0, start, end, rolled });
      walk(children, depth + 1);
    }
  };
  walk(roots, 0);
  // 循環父子：沒被走到的項目補在最後，確保不漏顯示
  for (const { it } of byId.values()) {
    if (!seen.has(it.id)) {
      seen.add(it.id);
      rows.push({ item: it, depth: 0, hasChildren: false, start: it.start, end: it.end, rolled: false });
    }
  }
  return rows;
}

/**
 * 項目目前狀態：
 *  done 已完成／unscheduled 沒日期／overdue 已過終點未完成／active 今天落在區間內／upcoming 還沒開始
 */
export function statusOf(row, todayIso) {
  const { item, start, end } = row;
  if (item.completed) return 'done';
  if (!start || !end) return 'unscheduled';
  if (end < todayIso) return 'overdue';
  if (start <= todayIso) return 'active';
  return 'upcoming';
}

/** 專案基本資料裡的日期（上線日、批次期限）→ 唯讀的「專案日期」里程碑，不寫進 tasks。 */
export function projectDateItems(info = {}) {
  const defs = [
    ['launch', '上線日', info.launchDate],
    ['batch1', '第一批資料期限', info.batch1Deadline],
    ['batch2', '第二批資料期限', info.batch2Deadline],
  ];
  return defs
    .map(([key, name, date]) => ({ key, name, date: toIso(date) }))
    .filter((d) => d.date)
    .map((d) => ({
      id: `project-date-${d.key}`,
      name: d.name,
      description: '',
      kind: 'milestone',
      start: d.date,
      end: d.date,
      parentId: null,
      sortOrder: 0,
      pic: '',
      progress: 0,
      completed: false,
      isInternal: false,
      url: '',
      derived: true,
    }))
    .sort((a, b) => a.start.localeCompare(b.start));
}
