import test from 'node:test';
import assert from 'node:assert/strict';
import { expandSelection, toggleSelection, planDelete } from './batchDelete.js';

const item = (id, extra = {}) => ({ id, name: id, kind: 'task', parentId: null, ...extra });
const dep = (pred, succ, lag = 0) => ({ id: `${pred}>${succ}`, pred, succ, lag });
const items = ['A', 'B', 'C', 'D', 'E'].map((id) => item(id));
const plain = (list) => list.map((d) => `${d.pred}>${d.succ}:${d.lag}`).sort();
const run = (deps, ids, its = items) => planDelete({ items: its, deps, ids });

test('A → B → C 刪 B：改接 A → C，延遲相加', () => {
  const p = run([dep('A', 'B', 1), dep('B', 'C', 2)], ['B']);
  assert.deepEqual(plain(p.add), ['A>C:3']);
  assert.deepEqual(p.touched.sort(), ['A>B', 'B>C']);
  assert.deepEqual(p.lostPreds, []);
});

test('連刪多項：一路接到最近的保留項目；分岔與匯合都接上', () => {
  const p = run([dep('A', 'B'), dep('B', 'C'), dep('C', 'D'), dep('C', 'E', -1)], ['B', 'C']);
  assert.deepEqual(plain(p.add), ['A>D:0', 'A>E:-1']);
});

test('同一對多條路徑取最大延遲；已有直接相依時只在需要時加大', () => {
  const deps = [dep('A', 'B', 2), dep('A', 'C', 0), dep('B', 'D'), dep('C', 'D')];
  assert.deepEqual(plain(run(deps, ['B', 'C']).add), ['A>D:2']);
  const bigger = run([...deps, dep('A', 'D', 1)], ['B', 'C']);
  assert.deepEqual(bigger.add, []);
  assert.deepEqual(bigger.update, [{ id: 'A>D', pred: 'A', succ: 'D', lag: 2 }]);
  assert.deepEqual(run([...deps, dep('A', 'D', 5)], ['B', 'C']).update, []);
});

test('刪掉起點：後續沒有前置會列出；仍有其他前置的不列', () => {
  const p = run([dep('A', 'B'), dep('A', 'C'), dep('D', 'C')], ['A']);
  assert.deepEqual(p.lostPreds, ['B']);
  assert.deepEqual(p.add, []);
});

test('不存在的 id 忽略；里程碑另外列出；循環資料不會無窮迴圈', () => {
  const its = [item('A'), item('M', { kind: 'milestone' })];
  assert.deepEqual(run([], ['M', 'zz'], its).ids, ['M']);
  assert.deepEqual(run([], ['M'], its).milestones.map((m) => m.id), ['M']);
  assert.deepEqual(run([dep('B', 'C'), dep('C', 'B'), dep('C', 'D')], ['B', 'C']).add, []);
});

test('勾階段帶出所有子項目；取消子項目時上層階段也取消', () => {
  const its = [item('P', { kind: 'phase' }), item('x', { parentId: 'P' }), item('y', { parentId: 'P' })];
  assert.deepEqual([...expandSelection(its, ['P'])].sort(), ['P', 'x', 'y']);
  const all = toggleSelection(its, new Set(), 'P');
  assert.deepEqual([...all].sort(), ['P', 'x', 'y']);
  assert.deepEqual([...toggleSelection(its, all, 'x')], ['y']);
  assert.equal(toggleSelection(its, all, 'P').size, 0);
});
