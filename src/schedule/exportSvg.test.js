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
const run = (items, extra = {}) => buildExport({ title: '台北花園大酒店 project timeline', items, cal: CAL, generatedOn: '2026-12-08', ...extra });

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
  assert.ok(svg.includes('台北花園大酒店 project timeline'));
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
    assert.ok(svg.includes('project timeline') && svg.includes('>Item<') && svg.includes(`Page ${i + 1} / ${r.pageCount}`));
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
