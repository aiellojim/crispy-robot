// 客戶版時程匯出：把「客戶可見」的時程項目畫成 1:√2 橫向（A3／A4 比例）的 SVG（一頁一張，列太多時自動分頁）。
// 純函式、不碰 DOM：UI 端把回傳的 SVG 字串轉成 PDF（A4 橫向）或 PNG。
//
// 內容規則（客戶看得到什麼）：
//  - 只含 isInternal = false 的任務與里程碑；內部項目、備註、負責人、進度以外的內部資訊一律不畫。
//  - 階段：本身客戶可見，或底下有客戶可見的項目，就當作標題列保留；起訖只用「被保留的後代」彙總，
//    內部階段自己存的日期不外露。
//  - 專案資訊的日期（上線日、批次期限）不在 tasks 內，不會出現；上線里程碑請建在時程裡並勾客戶可見。
//  - 相依箭頭（FS）：只畫「前置與後續都在匯出內、都有日期、且在同一頁」的；一律中性色，
//    不標紅（違反相依是內部的排程問題，不給客戶看）。經過內部項目的間接相依不補畫，跨頁的不畫（回報在 arrowSkipped）。
import { buildRows } from './tree.js';
import { toDayNumber, fromDayNumber } from './dates.js';
import { routeFS, toPath, arrowHead } from './arrows.js';

export const PAGE = { w: 1587, h: 1123 }; // 1:√2 橫向（A3 為 420 × 297 mm @96dpi；PDF 以 A4 橫向輸出，比例相同）
const M = 40;
const NAME_W = 360;
const DATE_W = 84;
const TABLE_W = NAME_W + DATE_W * 2;
const HEAD_H = 48; // 月 + 週兩層
const TITLE_BLOCK = 72;
const FOOT_H = 52;
const MIN_ROW = 30;
const MAX_ROW = 40;
const FONT = `"Noto Sans TC","PingFang TC","Microsoft JhengHei","Helvetica Neue",Arial,sans-serif`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const DEFAULT_COLORS = {
  text: '#1f2328', sub: '#6b7280', line: '#e5e7eb', head: '#f3f4f6',
  off: '#eceef1', accent: '#e8590c', done: '#2f9e44', phase: '#4b5563', arrow: '#4b5563',
};

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 估算文字寬度（px）：全形字 = 字級，其他約 0.58 倍。SVG 沒有自動換行，要自己估。 */
export function textWidth(str, fs) {
  let w = 0;
  for (const ch of String(str)) w += ch.codePointAt(0) >= 0x2e80 ? fs : fs * 0.58;
  return w;
}

/** 依寬度切成最多 maxLines 行；放不下的尾端用「…」。 */
export function wrapText(str, fs, maxW, maxLines) {
  const chars = [...String(str)];
  const lines = [];
  let cur = '', w = 0, i = 0;
  for (; i < chars.length; i++) {
    const cw = textWidth(chars[i], fs);
    if (w + cw > maxW && cur) {
      if (lines.length === maxLines - 1) break;
      lines.push(cur); cur = ''; w = 0;
    }
    cur += chars[i]; w += cw;
  }
  if (i < chars.length) { // 最後一行放不下，截斷加省略號
    while (cur && textWidth(cur + '…', fs) > maxW) cur = [...cur].slice(0, -1).join('');
    cur += '…';
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * 挑出客戶可見的項目（輸入是 normalizeTask 後的項目，輸出可直接丟給 buildRows）。
 * 內部階段只當標題保留時，自己的日期清掉，避免外露。
 * 客戶可見的階段：起訖用底下「全部」後代（含客戶看不到的）彙總，只外露日期範圍，不外露內部項目的名稱或內容；
 * 這樣階段底下的子任務都設為內部時，階段仍然有時間條，且階段條不會比實際工作短。
 */
export function selectCustomerItems(items) {
  const byId = new Map(items.map((it) => [it.id, it]));
  const fullSpan = new Map(buildRows(items).map((r) => [r.item.id, r])); // 含內部項目的完整彙總（只取日期）
  const keep = new Set();
  const asHeader = new Set();
  for (const it of items) {
    if (it.isInternal) continue;
    keep.add(it.id);
    // 往上把祖先階段也納入（當標題）
    const seen = new Set([it.id]);
    let p = it.parentId && byId.get(it.parentId);
    while (p && !seen.has(p.id)) {
      seen.add(p.id);
      if (p.kind === 'phase') { if (!keep.has(p.id)) { keep.add(p.id); asHeader.add(p.id); } }
      else break; // 非階段的上層不會被拉進來（內部任務底下的客戶可見項目，仍以最上層顯示）
      p = p.parentId && byId.get(p.parentId);
    }
  }
  return items
    .filter((it) => keep.has(it.id))
    .map((it) => {
      const o = { ...it };
      if (asHeader.has(it.id) && it.isInternal) { o.start = null; o.end = null; }
      else if (it.kind === 'phase' && !it.isInternal) {
        const f = fullSpan.get(it.id);
        if (f?.start && f?.end) { o.start = f.start; o.end = f.end; o.fixedSpan = true; }
      }
      // 上層不在保留清單裡（內部任務底下的客戶可見項目）→ 當最上層
      if (o.parentId && !keep.has(o.parentId)) o.parentId = null;
      return o;
    });
}

const fmtDate = (iso) => iso || '';

function dateRange(rows) {
  let lo = null, hi = null;
  for (const r of rows) {
    if (r.start && (!lo || r.start < lo)) lo = r.start;
    if (r.end && (!hi || r.end > hi)) hi = r.end;
  }
  if (!lo || !hi) return null;
  let a = toDayNumber(lo), b = toDayNumber(hi);
  const dow = (n) => new Date(n * 86400000).getUTCDay();
  a -= (dow(a) + 6) % 7; // 週一
  b += (7 - dow(b)) % 7; // 週日
  if (b - a + 1 < 28) b = a + 27;
  return { startN: a, endN: b, days: b - a + 1, first: lo, last: hi };
}

/**
 * @param {object} a
 * @param {string} a.title        表頭，例如 "台北花園大酒店 Project Timeline"
 * @param {Array}  a.items        normalizeTask 後的全部項目（內含內部項目，這裡會過濾）
 * @param {object} a.cal          buildCalendar 的結果（非工作日淡化用）
 * @param {Array}  [a.deps]       normalizeDep 後的相依 [{id, pred, succ}]，沒給就不畫箭頭
 * @param {string} a.generatedOn  產生日 YYYY-MM-DD
 * @param {object} [a.colors]
 * @returns {{ pages: string[], rowCount: number, pageCount: number, empty: boolean, arrowCount: number, arrowSkipped: number }}
 */
export function buildExport({ title, items, cal, generatedOn, deps = [], colors = {} }) {
  const C = { ...DEFAULT_COLORS, ...colors };
  const rows = buildRows(selectCustomerItems(items));
  if (!rows.length) return { pages: [], rowCount: 0, pageCount: 0, empty: true, arrowCount: 0, arrowSkipped: 0 };

  const range = dateRange(rows) ?? { startN: toDayNumber(generatedOn), endN: toDayNumber(generatedOn) + 27, days: 28, first: null, last: null };
  const tlX = M + TABLE_W;
  const tlW = PAGE.w - M - tlX;
  const px = tlW / range.days;

  const bodyTop = M + TITLE_BLOCK + HEAD_H;
  const bodyBottom = PAGE.h - M - FOOT_H;
  const avail = bodyBottom - bodyTop;
  const perPageMax = Math.floor(avail / MIN_ROW);
  const pageCount = Math.ceil(rows.length / perPageMax);
  const perPage = Math.ceil(rows.length / pageCount);
  const rowH = Math.max(MIN_ROW, Math.min(MAX_ROW, Math.floor(avail / perPage)));
  // 各頁列數平均分配（差距最多 1 列），最後一頁不會只剩一兩列
  const base = Math.floor(rows.length / pageCount), extra = rows.length % pageCount;
  const cuts = Array.from({ length: pageCount + 1 }, (_, i) => i * base + Math.min(i, extra));

  // 相依箭頭：前置、後續都在匯出的列裡且都有日期才畫；跨頁的畫不出來，只計數
  const rowIdx = new Map(rows.map((r, i) => [r.item.id, i]));
  const pageOf = (i) => cuts.findIndex((c, k) => i >= c && i < cuts[k + 1]);
  const edgesByPage = Array.from({ length: pageCount }, () => []);
  let arrowSkipped = 0;
  const seenEdge = new Set();
  for (const d of deps) {
    const a = rowIdx.get(d.pred), b = rowIdx.get(d.succ);
    if (a === undefined || b === undefined || a === b) continue;
    const ra = rows[a], rb = rows[b];
    if (ra.item.kind === 'phase' || rb.item.kind === 'phase') continue;
    if (!ra.start || !ra.end || !rb.start || !rb.end) continue;
    const key = `${a}>${b}`;
    if (seenEdge.has(key)) continue;
    seenEdge.add(key);
    const pa = pageOf(a);
    if (pa === pageOf(b)) edgesByPage[pa].push({ a, b }); else arrowSkipped++;
  }
  const arrowCount = edgesByPage.reduce((n, e) => n + e.length, 0);

  // 非工作日底色：連續的非工作日合併成一個矩形（整份只算一次，各頁共用）
  const shade = [];
  for (let i = 0; i < range.days; ) {
    if (cal.isWorkdayN(range.startN + i)) { i++; continue; }
    let j = i;
    while (j < range.days && !cal.isWorkdayN(range.startN + j)) j++;
    shade.push([i, j - i]);
    i = j;
  }
  // 週刻度：寬度不夠就隔週標
  const weekStep = Math.max(1, Math.ceil(46 / (px * 7)));
  const monthSegs = [];
  for (let i = 0; i < range.days; i++) {
    const iso = fromDayNumber(range.startN + i);
    const key = iso.slice(0, 7);
    const last = monthSegs[monthSegs.length - 1];
    if (last && last.key === key) last.len++;
    else monthSegs.push({ key, from: i, len: 1, y: +iso.slice(0, 4), m: +iso.slice(5, 7) - 1 });
  }

  const pages = [];
  for (let pi = 0; pi < pageCount; pi++) {
    const slice = rows.slice(cuts[pi], cuts[pi + 1]);
    const o = [];
    const push = (s) => o.push(s);
    push(`<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE.w}" height="${PAGE.h}" viewBox="0 0 ${PAGE.w} ${PAGE.h}" font-family='${FONT}'>`);
    push(`<rect width="${PAGE.w}" height="${PAGE.h}" fill="#ffffff"/>`);
    // 標題
    push(`<text x="${M}" y="${M + 26}" font-size="26" font-weight="700" fill="${C.text}">${esc(title)}</text>`);
    const span = range.first ? `${range.first} – ${range.last}` : '';
    const sub = [pageCount > 1 ? `Page ${pi + 1} / ${pageCount}` : '', span].filter(Boolean).join(' · ');
    if (sub) push(`<text x="${M}" y="${M + 50}" font-size="13" fill="${C.sub}">${esc(sub)}</text>`);

    const hy = M + TITLE_BLOCK;
    // 表頭底色與欄名
    push(`<rect x="${M}" y="${hy}" width="${PAGE.w - M * 2}" height="${HEAD_H}" fill="${C.head}"/>`);
    push(`<text x="${M + 10}" y="${hy + 30}" font-size="12" font-weight="700" fill="${C.sub}">Item</text>`);
    push(`<text x="${M + NAME_W + 8}" y="${hy + 30}" font-size="12" font-weight="700" fill="${C.sub}">Start</text>`);
    push(`<text x="${M + NAME_W + DATE_W + 8}" y="${hy + 30}" font-size="12" font-weight="700" fill="${C.sub}">End</text>`);
    // 月（上層）
    for (const s of monthSegs) {
      const x = tlX + s.from * px, w = s.len * px;
      push(`<line x1="${x.toFixed(1)}" y1="${hy}" x2="${x.toFixed(1)}" y2="${hy + HEAD_H}" stroke="${C.line}"/>`);
      const label = w >= 64 ? `${MONTHS[s.m]} ${s.y}` : w >= 28 ? `${MONTHS[s.m]}` : '';
      if (label) push(`<text x="${(x + 6).toFixed(1)}" y="${hy + 16}" font-size="12" font-weight="700" fill="${C.text}">${label}</text>`);
    }
    // 週（下層）
    for (let i = 0, k = 0; i < range.days; i += 7, k++) {
      if (k % weekStep) continue;
      const iso = fromDayNumber(range.startN + i);
      const x = tlX + i * px;
      push(`<text x="${(x + 4).toFixed(1)}" y="${hy + 38}" font-size="11" fill="${C.sub}">${+iso.slice(5, 7)}/${+iso.slice(8, 10)}</text>`);
    }
    push(`<line x1="${M}" y1="${hy + HEAD_H}" x2="${PAGE.w - M}" y2="${hy + HEAD_H}" stroke="${C.sub}"/>`);

    // 時間軸背景：非工作日、週線
    const bodyH = slice.length * rowH;
    for (const [i, n] of shade) push(`<rect x="${(tlX + i * px).toFixed(1)}" y="${bodyTop}" width="${(n * px).toFixed(1)}" height="${bodyH}" fill="${C.off}"/>`);
    for (let i = 0; i < range.days; i += 7) {
      push(`<line x1="${(tlX + i * px).toFixed(1)}" y1="${bodyTop}" x2="${(tlX + i * px).toFixed(1)}" y2="${bodyTop + bodyH}" stroke="${C.line}"/>`);
    }
    // 表格與時間軸分隔線
    push(`<line x1="${tlX}" y1="${hy}" x2="${tlX}" y2="${bodyTop + bodyH}" stroke="${C.sub}"/>`);

    // 列分隔線先畫（箭頭沿列縫走時才不會被淡灰線蓋掉），再畫箭頭，最後畫列的文字與圖形
    slice.forEach((_, i) => {
      const y = bodyTop + (i + 1) * rowH;
      push(`<line x1="${M}" y1="${y}" x2="${PAGE.w - M}" y2="${y}" stroke="${C.line}"/>`);
    });
    for (const { a, b } of edgesByPage[pi]) {
      const ra = rows[a], rb = rows[b];
      const col = (iso) => toDayNumber(iso) - range.startN;
      const x1 = ra.item.kind === 'milestone' ? tlX + (col(ra.start) + 0.5) * px + 9 : tlX + (col(ra.end) + 1) * px;
      const x2 = rb.item.kind === 'milestone' ? tlX + (col(rb.start) + 0.5) * px - 9 : tlX + col(rb.start) * px;
      const pts = routeFS({
        x1, y1: bodyTop + (a - cuts[pi]) * rowH + rowH / 2, x2, y2: bodyTop + (b - cuts[pi]) * rowH + rowH / 2,
        rowH, gap: Math.min(10, Math.max(4, px * 0.45)),
      }).map(([x, y]) => [+x.toFixed(1), +y.toFixed(1)]);
      const last = pts[pts.length - 1];
      push(`<path d="${toPath(pts)}" fill="none" stroke="${C.arrow}" stroke-opacity="0.85" stroke-width="1.2" stroke-linejoin="round"/>`);
      push(`<polygon points="${arrowHead(last[0], last[1])}" fill="${C.arrow}" fill-opacity="0.85"/>`);
    }

    slice.forEach((r, i) => {
      const it = r.item;
      const y = bodyTop + i * rowH;
      const cy = y + rowH / 2;
      // 名稱（依層級縮排，階段粗體）
      const indent = Math.min(r.depth, 3) * 16;
      const fs = 13;
      const lines = wrapText(it.name, fs, NAME_W - 16 - indent, rowH >= 34 ? 2 : 1);
      const lh = 15;
      const y0 = cy - ((lines.length - 1) * lh) / 2 + 4.5;
      lines.forEach((ln, k) => {
        push(`<text x="${M + 10 + indent}" y="${(y0 + k * lh).toFixed(1)}" font-size="${fs}"${it.kind === 'phase' ? ' font-weight="700"' : ''} fill="${C.text}">${esc(ln)}</text>`);
      });
      // 日期欄
      const ms = it.kind === 'milestone';
      if (r.start) {
        push(`<text x="${M + NAME_W + 8}" y="${cy + 4.5}" font-size="12" fill="${C.text}">${fmtDate(r.start)}</text>`);
        if (!ms && r.end && r.end !== r.start) push(`<text x="${M + NAME_W + DATE_W + 8}" y="${cy + 4.5}" font-size="12" fill="${C.text}">${fmtDate(r.end)}</text>`);
      } else if (it.kind !== 'phase') {
        push(`<text x="${M + NAME_W + 8}" y="${cy + 4.5}" font-size="12" fill="${C.sub}">TBD</text>`);
      }
      if (!r.start || !r.end) return;
      // 圖形
      const i0 = toDayNumber(r.start) - range.startN, i1 = toDayNumber(r.end) - range.startN;
      const x0 = tlX + i0 * px, w = Math.max(px, (i1 - i0 + 1) * px);
      const col = it.completed ? C.done : C.accent;
      if (ms) {
        const cx = tlX + (i0 + 0.5) * px, d = 8;
        push(`<polygon points="${cx.toFixed(1)},${cy - d} ${(cx + d).toFixed(1)},${cy} ${cx.toFixed(1)},${cy + d} ${(cx - d).toFixed(1)},${cy}" fill="${col}"/>`);
      } else if (it.kind === 'phase') {
        push(`<rect x="${x0.toFixed(1)}" y="${cy - 3}" width="${w.toFixed(1)}" height="6" rx="1.5" fill="${C.phase}"/>`);
        push(`<rect x="${x0.toFixed(1)}" y="${cy - 8}" width="2.5" height="16" fill="${C.phase}"/>`);
        push(`<rect x="${(x0 + w - 2.5).toFixed(1)}" y="${cy - 8}" width="2.5" height="16" fill="${C.phase}"/>`);
      } else {
        push(`<rect x="${x0.toFixed(1)}" y="${cy - 8}" width="${w.toFixed(1)}" height="16" rx="4" fill="${col}" fill-opacity="${it.completed ? 1 : 0.22}" stroke="${col}"/>`);
        if (!it.completed && it.progress > 0) push(`<rect x="${x0.toFixed(1)}" y="${cy - 8}" width="${(w * it.progress / 100).toFixed(1)}" height="16" rx="4" fill="${col}"/>`);
      }
    });

    // 頁尾：圖例、產生日
    const fy = PAGE.h - M - 8;
    let lx = tlX;
    const legend = (draw, label, width) => { draw(lx); push(`<text x="${lx + 22}" y="${fy + 4}" font-size="11" fill="${C.sub}">${label}</text>`); lx += width; };
    legend((x) => push(`<polygon points="${x + 8},${fy - 5} ${x + 13},${fy} ${x + 8},${fy + 5} ${x + 3},${fy}" fill="${C.accent}"/>`), 'Milestone', 96);
    legend((x) => push(`<rect x="${x}" y="${fy - 5}" width="16" height="10" rx="3" fill="${C.accent}" fill-opacity="0.22" stroke="${C.accent}"/>`), 'Task', 76);
    legend((x) => push(`<rect x="${x}" y="${fy - 2}" width="16" height="4" rx="1" fill="${C.phase}"/>`), 'Phase', 82);
    legend((x) => push(`<rect x="${x}" y="${fy - 5}" width="16" height="10" rx="3" fill="${C.done}"/>`), 'Completed', 100);
    legend((x) => push(`<rect x="${x}" y="${fy - 5}" width="16" height="10" fill="${C.off}" stroke="${C.line}"/>`), 'Weekend / holiday', 140);
    if (arrowCount > 0) {
      legend((x) => {
        push(`<path d="M${x} ${fy} L${x + 12} ${fy}" fill="none" stroke="${C.arrow}" stroke-width="1.2"/>`);
        push(`<polygon points="${arrowHead(x + 16, fy, 4)}" fill="${C.arrow}"/>`);
      }, 'Dependency (finish → start)', 180);
    }
    push(`<text x="${M}" y="${fy + 4}" font-size="11" fill="${C.sub}">Generated on ${esc(generatedOn)}</text>`);
    push('</svg>');
    pages.push(o.join('\n'));
  }
  return { pages, rowCount: rows.length, pageCount, empty: false, arrowCount, arrowSkipped };
}
