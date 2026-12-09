import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCalendar } from './dates.js';
import { planCascade } from './cascade.js';

const PLAIN = buildCalendar();
// 2026-12-07 是週一
const T = (id, start, end, extra = {}) => ({ id, name: id, kind: 'task', start, end, completed: false, ...extra });
const M = (id, d, extra = {}) => ({ id, name: id, kind: 'milestone', start: d, end: d, completed: false, ...extra });
const D = (pred, succ, lag = 0) => ({ id: `${pred}-${succ}`, pred, succ, lag, type: 'FS' });
const ch = (o) => new Map(Object.entries(o).map(([id, [start, end]]) => [id, { start, end }]));
const brief = (r) => r.moves.map((m) => `${m.id}:${m.to.start}~${m.to.end}:${m.shiftWd}`);

// A → B → C：A 12-07~12-09、B 12-10~12-11（2 日）、C 12-14（1 日）
const base = () => [T('A', '2026-12-07', '2026-12-09'), T('B', '2026-12-10', '2026-12-11'), T('C', '2026-12-14', '2026-12-14')];
const chain = [D('A', 'B'), D('B', 'C')];

test('前置拉長：下游依序推遲，長度不變，跨週末照工作日算', () => {
  const r = planCascade({ items: base(), deps: chain, changes: ch({ A: ['2026-12-07', '2026-12-11'] }), cal: PLAIN });
  assert.equal(r.error, null);
  assert.deepEqual(brief(r), ['B:2026-12-14~2026-12-15:2', 'C:2026-12-16~2026-12-16:2']);
  assert.deepEqual(r.moves[0].from, { start: '2026-12-10', end: '2026-12-11' });
});

test('前置提早或縮短：不會把下游往前拉', () => {
  const r = planCascade({ items: base(), deps: chain, changes: ch({ A: ['2026-12-07', '2026-12-08'] }), cal: PLAIN });
  assert.deepEqual(r.moves, []);
});

test('已經符合相依：沒有變動', () => {
  const r = planCascade({ items: base(), deps: chain, changes: ch({ A: ['2026-12-08', '2026-12-09'] }), cal: PLAIN });
  assert.deepEqual(r.moves, []);
});

test('延遲 lag 與負延遲', () => {
  const items = [T('A', '2026-12-07', '2026-12-07'), T('B', '2026-12-08', '2026-12-08')];
  const r1 = planCascade({ items, deps: [D('A', 'B', 2)], changes: ch({ A: ['2026-12-07', '2026-12-08'] }), cal: PLAIN });
  assert.deepEqual(brief(r1), ['B:2026-12-11~2026-12-11:3']); // A 終點 12-08 + 1 + lag 2 個工作日
  const r2 = planCascade({ items, deps: [D('A', 'B', -1)], changes: ch({ A: ['2026-12-07', '2026-12-09'] }), cal: PLAIN });
  assert.deepEqual(brief(r2), ['B:2026-12-09~2026-12-09:1']); // 負延遲：最早可開始 = 前置終點當天
});

test('多個前置：取最晚的那個；另一個前置沒動也要算進去', () => {
  const items = [T('A', '2026-12-07', '2026-12-07'), T('B', '2026-12-07', '2026-12-10'), T('C', '2026-12-11', '2026-12-11')];
  const deps = [D('A', 'C'), D('B', 'C')];
  // A 拉到 12-09，B 終點 12-10 → C 最早還是 12-11，不用推
  assert.deepEqual(planCascade({ items, deps, changes: ch({ A: ['2026-12-07', '2026-12-09'] }), cal: PLAIN }).moves, []);
  // A 拉到 12-11 → C 最早 12-14
  assert.deepEqual(brief(planCascade({ items, deps, changes: ch({ A: ['2026-12-07', '2026-12-11'] }), cal: PLAIN })), ['C:2026-12-14~2026-12-14:1']);
});

test('鑽石形：A→B、A→C、B→D、C→D，D 以最晚的前置為準，且每項只出現一次', () => {
  const items = [
    T('A', '2026-12-07', '2026-12-07'), T('B', '2026-12-08', '2026-12-08'), T('C', '2026-12-08', '2026-12-10'), T('D', '2026-12-11', '2026-12-11'),
  ];
  const deps = [D('A', 'B'), D('A', 'C'), D('B', 'D'), D('C', 'D')];
  const r = planCascade({ items, deps, changes: ch({ A: ['2026-12-07', '2026-12-09'] }), cal: PLAIN });
  // B → 12-10；C（3 日）→ 12-10~12-14；D 最早 = C 終點 12-14 的下一個工作日 12-15
  assert.deepEqual(brief(r), ['B:2026-12-10~2026-12-10:2', 'C:2026-12-10~2026-12-14:2', 'D:2026-12-15~2026-12-15:2']);
  assert.equal(new Set(r.moves.map((m) => m.id)).size, 3);
});

test('3 個工作日的任務從週四推到週一：終點在週三', () => {
  const items = [T('A', '2026-12-07', '2026-12-07'), T('B', '2026-12-10', '2026-12-14')];
  const r = planCascade({ items, deps: [D('A', 'B')], changes: ch({ A: ['2026-12-07', '2026-12-10'] }), cal: PLAIN });
  assert.deepEqual(brief(r), ['B:2026-12-11~2026-12-15:1']); // B 本來 12-10~12-14 共 3 個工作日（四五一）
});

test('假日：落點跳過假日，終點也跳過', () => {
  const cal = buildCalendar({ regionRows: [{ day: '2026-12-15', kind: 'holiday', name: '測試假日' }], coveredYears: [2026] });
  const items = [T('A', '2026-12-07', '2026-12-09'), T('B', '2026-12-10', '2026-12-11')];
  const r = planCascade({ items, deps: [D('A', 'B')], changes: ch({ A: ['2026-12-07', '2026-12-14'] }), cal });
  // A 終點週一 12-14 → B 最早 12-15 是假日 → 12-16（週五、週一、週三 = 順延 3 個工作日）；2 日 → 12-16~12-17
  assert.deepEqual(brief(r), ['B:2026-12-16~2026-12-17:3']);
});

test('里程碑被推：單一日期；已完成的項目不移動，只回報', () => {
  const items = [T('A', '2026-12-07', '2026-12-07'), M('M', '2026-12-08'), T('X', '2026-12-08', '2026-12-08', { completed: true })];
  const deps = [D('A', 'M'), D('A', 'X')];
  const r = planCascade({ items, deps, changes: ch({ A: ['2026-12-07', '2026-12-10'] }), cal: PLAIN });
  assert.deepEqual(brief(r), ['M:2026-12-11~2026-12-11:3']);
  assert.deepEqual(r.keptDone, [{ id: 'X', name: 'X', earliest: '2026-12-11' }]);
});

test('已完成的項目不動時，它的下游以它實際日期為準（不會被連帶推）', () => {
  const items = [T('A', '2026-12-07', '2026-12-07'), T('X', '2026-12-08', '2026-12-08', { completed: true }), T('Y', '2026-12-09', '2026-12-09')];
  const r = planCascade({ items, deps: [D('A', 'X'), D('X', 'Y')], changes: ch({ A: ['2026-12-07', '2026-12-10'] }), cal: PLAIN });
  assert.deepEqual(r.moves, []);
  assert.equal(r.keptDone.length, 1);
});

test('使用者這次明確改的項目不被推（階段拖曳會同時改多個）', () => {
  const items = [T('A', '2026-12-07', '2026-12-07'), T('B', '2026-12-08', '2026-12-08'), T('C', '2026-12-09', '2026-12-09')];
  const deps = [D('A', 'B'), D('B', 'C')];
  // A、B 一起被改（B 在 12-09），C 依 B 的新日期推
  const r = planCascade({ items, deps, changes: ch({ A: ['2026-12-08', '2026-12-08'], B: ['2026-12-09', '2026-12-09'] }), cal: PLAIN });
  assert.deepEqual(brief(r), ['C:2026-12-10~2026-12-10:1']);
});

test('沒有日期的項目、階段不參與；沒有下游就沒有結果', () => {
  const items = [T('A', '2026-12-07', '2026-12-07'), T('B', '', '', { start: null, end: null }), { id: 'P', name: 'P', kind: 'phase', start: '2026-12-08', end: '2026-12-08', completed: false }];
  const r = planCascade({ items, deps: [D('A', 'B'), D('A', 'P')], changes: ch({ A: ['2026-12-07', '2026-12-10'] }), cal: PLAIN });
  assert.deepEqual(r.moves, []);
  assert.deepEqual(planCascade({ items, deps: [], changes: ch({ A: ['2026-12-07', '2026-12-10'] }), cal: PLAIN }).moves, []);
});

test('資料異常的循環：不算、回報 cycle', () => {
  const items = [T('A', '2026-12-07', '2026-12-07'), T('B', '2026-12-08', '2026-12-08'), T('C', '2026-12-09', '2026-12-09')];
  const r = planCascade({ items, deps: [D('A', 'B'), D('B', 'C'), D('C', 'B')], changes: ch({ A: ['2026-12-07', '2026-12-10'] }), cal: PLAIN });
  assert.equal(r.error, 'cycle');
  assert.deepEqual(r.moves, []);
});
