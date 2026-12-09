import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCalendar } from './dates.js';
import { impactOf } from './impact.js';

const PLAIN = buildCalendar();
// 2026-12-07 是週一；今天 = 週三 12-09
const TODAY = '2026-12-09';
const T = (id, start, end, extra = {}) => ({ id, name: id, kind: 'task', start, end, completed: false, ...extra });
const M = (id, d, extra = {}) => ({ id, name: id, kind: 'milestone', start: d, end: d, completed: false, ...extra });
const D = (pred, succ, lag = 0) => ({ id: `${pred}-${succ}`, pred, succ, lag, type: 'FS' });
const run = (id, items, deps, today = TODAY) => impactOf({ id, items, deps, cal: PLAIN, today });
const brief = (r) => r.moves.map((m) => `${m.id}:${m.to.start}~${m.to.end}:+${m.shiftWd}`);

test('下游集合與相依：只含往後的項目，不含上游與無關項目', () => {
  const items = [T('P', '2026-12-01', '2026-12-02'), T('A', '2026-12-03', '2026-12-04'), T('B', '2026-12-07', '2026-12-08'), T('C', '2026-12-10', '2026-12-10'), T('X', '2026-12-10', '2026-12-11')];
  const deps = [D('P', 'A'), D('A', 'B'), D('B', 'C'), D('X', 'C')];
  const r = run('A', items, deps);
  assert.deepEqual([...r.downstream].sort(), ['B', 'C']);
  assert.deepEqual([...r.members].sort(), ['A', 'B', 'C']);
  assert.deepEqual([...r.edgeIds].sort(), ['A-B', 'B-C']); // P-A、X-C 不算
});

test('沒有下游：空集合、沒有延後', () => {
  const r = run('A', [T('A', '2026-12-01', '2026-12-02')], []);
  assert.equal(r.downstream.size, 0);
  assert.deepEqual(r.moves, []);
});

test('未逾期（終點今天或之後）：只高亮，不算延後', () => {
  const items = [T('A', '2026-12-08', '2026-12-09'), T('B', '2026-12-10', '2026-12-10')];
  const r = run('A', items, [D('A', 'B')]);
  assert.equal(r.overdue, false);
  assert.deepEqual(r.moves, []);
});

test('已完成：即使終點早於今天也不算逾期', () => {
  const items = [T('A', '2026-12-01', '2026-12-02', { completed: true }), T('B', '2026-12-03', '2026-12-03')];
  const r = run('A', items, [D('A', 'B')]);
  assert.equal(r.overdue, false);
  assert.deepEqual(r.moves, []);
});

test('逾期未完成：假設今天完成，下游依序延後（工作日數）', () => {
  // A 12-01~12-02 已逾期；今天 12-09 完成 → B 最早 12-10（原 12-03，1 日）、C 最早 12-11（原 12-07）
  const items = [T('A', '2026-12-01', '2026-12-02'), T('B', '2026-12-03', '2026-12-03'), T('C', '2026-12-07', '2026-12-08')];
  const r = run('A', items, [D('A', 'B'), D('B', 'C')]);
  assert.equal(r.overdue, true);
  assert.equal(r.assumedEnd, '2026-12-09');
  assert.deepEqual(brief(r), ['B:2026-12-10~2026-12-10:+5', 'C:2026-12-11~2026-12-14:+4']);
  assert.equal(r.maxShift, 5);
});

test('今天是週末：以前一個工作日當完成日', () => {
  const items = [T('A', '2026-12-01', '2026-12-02'), T('B', '2026-12-03', '2026-12-03')];
  const r = run('A', items, [D('A', 'B')], '2026-12-12'); // 週六
  assert.equal(r.assumedEnd, '2026-12-11');
  assert.deepEqual(brief(r), ['B:2026-12-14~2026-12-14:+7']);
});

test('逾期但下游本來就排得夠晚：沒有延後', () => {
  const items = [T('A', '2026-12-01', '2026-12-02'), T('B', '2026-12-15', '2026-12-16')];
  const r = run('A', items, [D('A', 'B')]);
  assert.equal(r.overdue, true);
  assert.deepEqual(r.moves, []);
});

test('逾期的里程碑：假設今天達成', () => {
  const items = [M('M', '2026-12-02'), T('B', '2026-12-03', '2026-12-04')];
  const r = run('M', items, [D('M', 'B')]);
  assert.deepEqual(brief(r), ['B:2026-12-10~2026-12-11:+5']);
});

test('已完成的下游不移動，另外回報', () => {
  const items = [T('A', '2026-12-01', '2026-12-02'), T('B', '2026-12-03', '2026-12-03', { completed: true })];
  const r = run('A', items, [D('A', 'B')]);
  assert.deepEqual(r.moves, []);
  assert.deepEqual(r.keptDone.map((k) => k.id), ['B']);
});

test('本來就違反相依而要順延的項目，不算在這個任務頭上', () => {
  // A 逾期；B 依 A（早已違反：A 12-02 → B 最早 12-03，但 B 在 12-02）；今天完成後 B 最早 12-10
  // 基準（A 維持原日期）：B 被推到 12-03；假設今天完成：B 被推到 12-10 → 以基準為起點，延後 5 個工作日（12-03 → 12-10）
  const items = [T('A', '2026-12-01', '2026-12-02'), T('B', '2026-12-02', '2026-12-02')];
  const r = run('A', items, [D('A', 'B')]);
  assert.equal(r.moves[0].from.start, '2026-12-03');
  assert.equal(r.moves[0].shiftWd, 5);
  // 已經違反、但今天完成後的結果與基準相同 → 不列（B 在基準就是 12-10 以後的情況）
  const items2 = [T('A', '2026-12-08', '2026-12-08'), T('B', '2026-12-08', '2026-12-08')];
  const r2 = run('A', items2, [D('A', 'B')], '2026-12-09'); // A 昨天結束、今天還沒完成
  assert.equal(r2.moves[0].from.start, '2026-12-09');
});

test('階段與不存在的 id：不分析', () => {
  const items = [{ id: 'P', name: 'P', kind: 'phase', start: '2026-12-01', end: '2026-12-02', completed: false }];
  assert.equal(run('P', items, []), null);
  assert.equal(run('nope', items, []), null);
});
