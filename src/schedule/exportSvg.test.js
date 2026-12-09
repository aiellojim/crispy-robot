import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCalendar } from './dates.js';
import { normalizeTask } from './tree.js';
import { buildExport, selectCustomerItems, wrapText, textWidth, esc, PAGE } from './exportSvg.js';

const CAL = buildCalendar({ regionRows: ['2026-12-25', '2027-01-01'].map((day) => ({ day, kind: 'holiday' })), coveredYears: [2026, 2027] });
const mk = (o) => normalizeTask({ id: 'x', name: 'n', type: 'period', is_internal: true, completed: false, progress: 0, sort_order: 0, kind: null, parent_id: null, ...o });
const sample = () => [
  mk({ id: 'p', name: '現場部署', kind: 'phase', is_internal: true, period_start: '2026-12-08', period_end: '2026-12-08', sort_order: 1 }), // 內部階段，自己存的日期不能外露
  mk({ id: 'a', name: '機台安裝', parent_id: 'p', is_internal: false, period_start: '2026-12-21', period_end: '2026-12-29', sort_order: 1, progress: 50 }),
  mk({ id: 'b', name: 'SECRET 內部測試', parent_id: 'p', is_internal: true, period_start: '2026-12-30', period_end: '2027-01-05', sort_order: 2, description: 'SECRET 備註' }),
  mk({ id: 'm', name: '正式上線', type: 'deadline', deadline: '2027-01-15', is_internal: false, sort_order: 2 }),
  mk({ id: 'u', name: '尚未排程項目', is_internal: false, sort_order: 3 }),
];
const run = (items, extra = {}) => buildExport({ title: '台北花園大酒店 Project Timeline', items, cal: CAL, generatedOn: '2026-12-08', ...extra });

test('selectCustomerItems：只留客戶可見；內部階段有可見後代時當標題且日期清掉', () => {
  const sel = selectCustomerItems(sample());
  assert.deepEqual(sel.map((i) => i.id).sort(), ['a', 'm', 'p', 'u']);
  const p = sel.find((i) => i.id === 'p');
  assert.equal(p.start, null); assert.equal(p.end, null);
});

test('selectCustomerItems：內部任務底下的客戶可見項目改當最上層；階段底下全是內部就不出現', () => {
  const items = [
    mk({ id: 't', name: '內部任務', is_internal: true, period_start: '2026-12-08', period_end: '2026-12-09' }),
    mk({ id: 'c', name: '客戶可見子項', parent_id: 't', is_internal: false, period_start: '2026-12-10', period_end: '2026-12-11' }),
    mk({ id: 'p2', name: '全內部階段', kind: 'phase', is_internal: true }),
    mk({ id: 'z', name: '內部', parent_id: 'p2', is_internal: true, period_start: '2026-12-10', period_end: '2026-12-11' }),
  ];
  const sel = selectCustomerItems(items);
  assert.deepEqual(sel.map((i) => [i.id, i.parentId]), [['c', null]]);
});

test('buildExport：不外露內部名稱與備註；標題與日期範圍在裡面；單頁 A3 橫向', () => {
  const r = run(sample(), { generatedOn: '2026-12-09' });
  assert.equal(r.empty, false); assert.equal(r.pageCount, 1); assert.equal(r.rowCount, 4);
  const svg = r.pages[0];
  assert.ok(svg.startsWith('<svg') && svg.trim().endsWith('</svg>'));
  assert.ok(svg.includes(`width="${PAGE.w}"`) && svg.includes(`height="${PAGE.h}"`));
  assert.ok(svg.includes('台北花園大酒店 Project Timeline'));
  assert.ok(svg.includes('2026-12-21 – 2027-01-15'));
  assert.ok(!svg.includes('SECRET') && !svg.includes('2026-12-08')); // 內部階段的假日期也不能出現
  assert.ok(svg.includes('機台安裝') && svg.includes('正式上線') && svg.includes('現場部署'));
  assert.ok(svg.includes('TBD')); // 未排程的客戶可見項目
  assert.ok(svg.includes('Generated on 2026-12-09'));
});

test('buildExport：沒有客戶可見項目時 empty', () => {
  const r = run([mk({ id: 'a', name: '內部', period_start: '2026-12-08', period_end: '2026-12-09' })]);
  assert.equal(r.empty, true); assert.deepEqual(r.pages, []);
});

test('buildExport：標題與名稱會跳脫 XML 特殊字元', () => {
  const r = run([mk({ id: 'a', name: 'A & B <測試> "q"', is_internal: false, period_start: '2026-12-08', period_end: '2026-12-09' })], { title: 'X & Y <project> timeline' });
  const svg = r.pages[0];
  assert.ok(svg.includes('X &amp; Y &lt;project&gt; timeline'));
  assert.ok(svg.includes('A &amp; B &lt;測試&gt; &quot;q&quot;'));
  assert.ok(!/&(?!amp;|lt;|gt;|quot;|#39;)/.test(svg));
});

test('buildExport：列太多會分頁，各頁都有表頭與標題，列數平均分配', () => {
  const items = Array.from({ length: 70 }, (_, i) => mk({ id: `t${i}`, name: `任務 ${i}`, is_internal: false, period_start: '2026-12-08', period_end: '2026-12-10', sort_order: i }));
  const r = run(items);
  assert.equal(r.rowCount, 70); assert.ok(r.pageCount >= 3);
  r.pages.forEach((svg, i) => {
    assert.ok(svg.includes('Project Timeline') && svg.includes('>Item<') && svg.includes(`Page ${i + 1} / ${r.pageCount}`));
  });
  const rows = r.pages.map((svg) => (svg.match(/任務 \d+/g) || []).length);
  assert.ok(Math.max(...rows) - Math.min(...rows) <= 1, `uneven: ${rows}`);
});

test('buildExport：非工作日（週末、假日）有底色，且連續的合併成一個矩形', () => {
  const r = run([mk({ id: 'a', name: '跨年', is_internal: false, period_start: '2026-12-24', period_end: '2027-01-04' })]);
  const off = (r.pages[0].match(/fill="#eceef1"/g) || []).length;
  // 範圍 12/21–1/17（不足 4 週補到 28 天）：12/25–27（假日＋週末）、1/1–3（假日＋週末）、1/9–10、1/16–17 各合成一塊，圖例還有 1 個
  assert.equal(off, 4 + 1);
});

test('wrapText／textWidth／esc', () => {
  assert.equal(textWidth('中文', 10), 20);
  assert.deepEqual(wrapText('short', 13, 300, 2), ['short']);
  const w = wrapText('這是一段很長很長很長很長很長的項目名稱需要換行', 13, 100, 2);
  assert.equal(w.length, 2); assert.ok(w[1].endsWith('…') || textWidth(w[1], 13) <= 100);
  assert.ok(w.every((l) => textWidth(l, 13) <= 100 + 1));
  assert.equal(esc(`<a href="x">&</a>`), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
});

// ── 相依箭頭（2d） ──
const dep = (id, pred, succ) => ({ id, pred, succ, lag: 0, type: 'FS' });
const vis = (o) => mk({ is_internal: false, ...o });
const arrowPaths = (svg) => svg.match(/<path d="M[^"]*" fill="none" stroke="#4b5563" stroke-opacity="0.85"/g) || [];

test('箭頭：兩端都客戶可見才畫，用中性色，圖例有 Dependency；沒給 deps 就沒有', () => {
  const items = [
    vis({ id: 'a', name: '資料回填', period_start: '2026-12-08', period_end: '2026-12-10', sort_order: 1 }),
    vis({ id: 'b', name: '機台安裝', period_start: '2026-12-14', period_end: '2026-12-16', sort_order: 2 }),
  ];
  const r = run(items, { deps: [dep('d1', 'a', 'b')] });
  assert.equal(r.arrowCount, 1); assert.equal(r.arrowSkipped, 0);
  assert.equal(arrowPaths(r.pages[0]).length, 1);
  assert.ok(r.pages[0].includes('Dependency (finish → start)'));
  const none = run(items);
  assert.equal(none.arrowCount, 0); assert.equal(arrowPaths(none.pages[0]).length, 0);
  assert.ok(!none.pages[0].includes('Dependency'));
});

test('箭頭：尖端在後續 bar 的左緣、起點在前置 bar 的右緣；里程碑留 9px', () => {
  const items = [
    vis({ id: 'a', name: '前置', period_start: '2026-12-08', period_end: '2026-12-10', sort_order: 1 }),
    vis({ id: 'm', name: '客戶確認', type: 'deadline', deadline: '2026-12-22', sort_order: 2 }),
  ];
  const svg = run(items, { deps: [dep('d1', 'a', 'm')] }).pages[0];
  const d = svg.match(/<path d="(M[^"]*)" fill="none" stroke="#4b5563"/)[1];
  const pts = d.split(/[ML]/).filter(Boolean).map((t) => t.trim().split(' ').map(Number));
  const head = svg.match(/<polygon points="([\d.]+),([\d.]+) [^"]*" fill="#4b5563"/);
  assert.deepEqual([+head[1], +head[2]], pts[pts.length - 1]); // 箭頭尖端 = 折線終點
  // 前置 bar 的右緣 = 它的 rect 的 x + width
  const bar = svg.match(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="16" rx="4" fill="#e8590c" fill-opacity="0.22"/);
  assert.ok(Math.abs(pts[0][0] - (+bar[1] + +bar[2])) < 0.2);
  // 里程碑菱形最左點 = 箭頭尖端 + 9 − 8 = 差 1px
  const dia = svg.match(/<polygon points="([\d.]+),([\d.]+) ([\d.]+),([\d.]+) ([\d.]+),([\d.]+) ([\d.]+),([\d.]+)" fill="#e8590c"/);
  assert.ok(Math.abs(+dia[7] - pts[pts.length - 1][0] - 1) < 0.2);
});

test('箭頭：經過內部項目的相依不畫、內部名稱不外露；階段與沒日期的項目不畫', () => {
  const items = [
    vis({ id: 'a', name: '前置', period_start: '2026-12-08', period_end: '2026-12-09', sort_order: 1 }),
    mk({ id: 'x', name: 'SECRET 內部', is_internal: true, period_start: '2026-12-10', period_end: '2026-12-11', sort_order: 2 }),
    vis({ id: 'b', name: '後續', period_start: '2026-12-14', period_end: '2026-12-15', sort_order: 3 }),
    vis({ id: 'ph', name: '階段', kind: 'phase', sort_order: 4 }),
    vis({ id: 'u', name: '未排程', sort_order: 5 }),
  ];
  const r = run(items, { deps: [dep('d1', 'a', 'x'), dep('d2', 'x', 'b'), dep('d3', 'a', 'ph'), dep('d4', 'a', 'u')] });
  assert.equal(r.arrowCount, 0); assert.equal(r.arrowSkipped, 0);
  assert.ok(!r.pages[0].includes('SECRET') && !r.pages[0].includes('Dependency'));
});

test('箭頭：違反相依（後續比前置完成還早）仍用中性色，不標紅，且繞行', () => {
  const items = [
    vis({ id: 'a', name: '前置', period_start: '2026-12-08', period_end: '2026-12-11', sort_order: 1 }),
    vis({ id: 'b', name: '後續', period_start: '2026-12-09', period_end: '2026-12-10', sort_order: 2 }),
  ];
  const svg = run(items, { deps: [dep('d1', 'a', 'b')] }).pages[0];
  assert.equal(arrowPaths(svg).length, 1);
  assert.ok(!/#(e03131|c92a2a|f03e3e|fa5252|e5484d)/i.test(svg)); // 沒有任何紅色
  const d = svg.match(/<path d="(M[^"]*)" fill="none" stroke="#4b5563"/)[1];
  assert.ok(d.split('L').length >= 6); // 繞行：6 個頂點
});

test('箭頭：跨頁的相依不畫、計入 arrowSkipped；同頁的照畫；重複相依只畫一次', () => {
  const items = Array.from({ length: 70 }, (_, i) => vis({ id: `t${i}`, name: `任務 ${i}`, period_start: '2026-12-08', period_end: '2026-12-10', sort_order: i }));
  const r = run(items, { deps: [dep('d1', 't0', 't69'), dep('d2', 't0', 't1'), dep('d3', 't0', 't1')] });
  assert.ok(r.pageCount >= 3);
  assert.equal(r.arrowSkipped, 1); assert.equal(r.arrowCount, 1);
  assert.equal(arrowPaths(r.pages[0]).length, 1);
  assert.equal(r.pages.slice(1).reduce((n, s) => n + arrowPaths(s).length, 0), 0);
});

test('客戶可見的階段：子任務全是內部也要有彙總條，日期含內部項目、名稱不外露', () => {
  const items = [
    mk({ id: 'ph', name: '設定與開發', kind: 'phase', is_internal: false, sort_order: 1 }),
    mk({ id: 'h1', name: 'HIDDEN 建立後台', parent_id: 'ph', is_internal: true, period_start: '2026-12-08', period_end: '2026-12-14', sort_order: 1 }),
    mk({ id: 'h2', name: 'HIDDEN 正式分機', parent_id: 'ph', is_internal: true, period_start: '2026-12-21', period_end: '2026-12-29', sort_order: 2 }),
    mk({ id: 'v', name: '正式上線', type: 'deadline', deadline: '2027-01-15', is_internal: false, sort_order: 2 }),
  ];
  const sel = selectCustomerItems(items);
  assert.deepEqual(sel.map((i) => i.id).sort(), ['ph', 'v']);
  const ph = sel.find((i) => i.id === 'ph');
  assert.equal(ph.start, '2026-12-08'); assert.equal(ph.end, '2026-12-29'); assert.equal(ph.fixedSpan, true);
  const r = run(items);
  assert.equal(r.rowCount, 2);
  const svg = r.pages[0];
  assert.ok(svg.includes('設定與開發') && svg.includes('2026-12-08') && svg.includes('2026-12-29')); // 階段列的起訖日（含內部項目的範圍）
  assert.ok(!svg.includes('HIDDEN') && !svg.includes('TBD')); // 階段有條，不會顯示 TBD
});

test('客戶可見的階段：部分子項可見時，日期仍取全部後代（可見子項之外的更晚日期也算）', () => {
  const items = [
    mk({ id: 'ph', name: '設定與開發', kind: 'phase', is_internal: false, sort_order: 1 }),
    mk({ id: 'a', name: '可見子項', parent_id: 'ph', is_internal: false, period_start: '2026-12-08', period_end: '2026-12-10', sort_order: 1 }),
    mk({ id: 'b', name: 'HIDDEN 較晚', parent_id: 'ph', is_internal: true, period_start: '2026-12-21', period_end: '2026-12-22', sort_order: 2 }),
  ];
  const ph = selectCustomerItems(items).find((i) => i.id === 'ph');
  assert.equal(ph.start, '2026-12-08'); assert.equal(ph.end, '2026-12-22');
  assert.ok(!run(items).pages[0].includes('HIDDEN'));
});

test('客戶可見的階段：底下完全沒日期時沿用階段自己的（沒有就不畫條）', () => {
  const items = [mk({ id: 'ph', name: '空階段', kind: 'phase', is_internal: false }), mk({ id: 'h', name: 'HIDDEN', parent_id: 'ph', is_internal: true })];
  const ph = selectCustomerItems(items).find((i) => i.id === 'ph');
  assert.equal(ph.start, null); assert.equal(ph.fixedSpan, undefined);
});
