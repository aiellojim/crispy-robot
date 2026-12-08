import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTask, buildRows, statusOf, projectDateItems, kindOf } from './tree.js';

test('舊資料：kind 為 NULL 時依 type 推導', () => {
  assert.equal(kindOf({ type: 'deadline' }), 'milestone');
  assert.equal(kindOf({ type: 'period' }), 'task');
  assert.equal(kindOf({ type: 'period', kind: 'phase' }), 'phase');
  assert.equal(kindOf({ type: 'deadline', kind: 'bogus' }), 'milestone');
});

test('normalizeTask：milestone 用 deadline，task 用 period_start／period_end', () => {
  const m = normalizeTask({ id: 'a', name: 'UAT', type: 'deadline', deadline: '2026-12-10' });
  assert.deepEqual([m.kind, m.start, m.end], ['milestone', '2026-12-10', '2026-12-10']);
  const t = normalizeTask({ id: 'b', name: '建置', type: 'period', period_start: '2026-12-01', period_end: '2026-12-09' });
  assert.deepEqual([t.kind, t.start, t.end], ['task', '2026-12-01', '2026-12-09']);
});

test('normalizeTask：缺漏與異常日期', () => {
  assert.equal(normalizeTask({ id: 'a', type: 'deadline', deadline: '' }).start, null);
  assert.equal(normalizeTask({ id: 'a', type: 'deadline', deadline: null }).end, null);
  const onlyEnd = normalizeTask({ id: 'a', type: 'period', period_end: '2026-12-09' });
  assert.deepEqual([onlyEnd.start, onlyEnd.end], ['2026-12-09', '2026-12-09']);
  const reversed = normalizeTask({ id: 'a', type: 'period', period_start: '2026-12-09', period_end: '2026-12-01' });
  assert.equal(reversed.end, '2026-12-09');
  assert.equal(normalizeTask({ id: 'a', type: 'deadline', deadline: '2026-12-10T00:00:00+00:00' }).start, '2026-12-10');
  assert.equal(normalizeTask({ id: 'a', type: 'deadline', deadline: 'abc' }).start, null);
  assert.equal(normalizeTask({ id: 'a', name: '   ' }).name, '（未命名）');
});

test('normalizeTask：進度——完成一律 100，未完成最多 99', () => {
  assert.equal(normalizeTask({ id: 'a', completed: true, progress: 10 }).progress, 100);
  assert.equal(normalizeTask({ id: 'a', progress: 250 }).progress, 99);
  assert.equal(normalizeTask({ id: 'a', progress: 100, completed: false }).progress, 99);
  assert.equal(normalizeTask({ id: 'a', progress: -5 }).progress, 0);
  assert.equal(normalizeTask({ id: 'a', progress: null }).progress, 0);
  assert.equal(normalizeTask({ id: 'a', progress: 40 }).progress, 40);
});

const mk = (o) => normalizeTask({ type: 'period', ...o });

test('buildRows：依 sort_order 排序，同值保持輸入順序', () => {
  const rows = buildRows([
    mk({ id: 'c', sort_order: 30 }), mk({ id: 'a', sort_order: 10 }), mk({ id: 'b2', sort_order: 20 }), mk({ id: 'b1', sort_order: 20 }),
  ]);
  assert.deepEqual(rows.map((r) => r.item.id), ['a', 'b2', 'b1', 'c']);
});

test('buildRows：層級縮排、子項緊接在父項後', () => {
  const rows = buildRows([
    mk({ id: 'p', kind: 'phase', sort_order: 10 }),
    mk({ id: 'x', sort_order: 20 }),
    mk({ id: 'c2', parent_id: 'p', sort_order: 2 }),
    mk({ id: 'c1', parent_id: 'p', sort_order: 1 }),
    mk({ id: 'g', parent_id: 'c1', sort_order: 1 }),
  ]);
  assert.deepEqual(rows.map((r) => [r.item.id, r.depth]), [['p', 0], ['c1', 1], ['g', 2], ['c2', 1], ['x', 0]]);
  assert.equal(rows[0].hasChildren, true);
});

test('buildRows：phase 沒日期時由後代彙總', () => {
  const rows = buildRows([
    mk({ id: 'p', kind: 'phase' }),
    mk({ id: 'a', parent_id: 'p', period_start: '2026-12-03', period_end: '2026-12-08', sort_order: 1 }),
    mk({ id: 'b', parent_id: 'p', period_start: '2026-12-01', period_end: '2026-12-04', sort_order: 2 }),
  ]);
  assert.deepEqual([rows[0].start, rows[0].end, rows[0].rolled], ['2026-12-01', '2026-12-08', true]);
  const own = buildRows([mk({ id: 'p', kind: 'phase', period_start: '2026-11-01', period_end: '2026-11-02' }), mk({ id: 'a', parent_id: 'p', period_start: '2026-12-03', period_end: '2026-12-08' })]);
  assert.equal(own[0].rolled, false);
  assert.equal(own[0].start, '2026-11-01');
});

test('buildRows：parent 不存在或自己指自己，當最上層；循環不漏也不無窮迴圈', () => {
  const orphan = buildRows([mk({ id: 'a', parent_id: 'gone' }), mk({ id: 'b', parent_id: 'b' })]);
  assert.deepEqual(orphan.map((r) => [r.item.id, r.depth]), [['a', 0], ['b', 0]]);
  const cyc = buildRows([mk({ id: 'a', parent_id: 'b' }), mk({ id: 'b', parent_id: 'a' }), mk({ id: 'z' })]);
  assert.deepEqual(cyc.map((r) => r.item.id).sort(), ['a', 'b', 'z']);
});

test('statusOf', () => {
  const row = (o) => { const [r] = buildRows([mk(o)]); return r; };
  const today = '2026-12-10';
  assert.equal(statusOf(row({ id: 'a', period_start: '2026-12-01', period_end: '2026-12-05' }), today), 'overdue');
  assert.equal(statusOf(row({ id: 'a', period_start: '2026-12-01', period_end: '2026-12-05', completed: true }), today), 'done');
  assert.equal(statusOf(row({ id: 'a', period_start: '2026-12-08', period_end: '2026-12-12' }), today), 'active');
  assert.equal(statusOf(row({ id: 'a', period_start: '2026-12-11', period_end: '2026-12-12' }), today), 'upcoming');
  assert.equal(statusOf(row({ id: 'a' }), today), 'unscheduled');
  assert.equal(statusOf(row({ id: 'a', period_start: '2026-12-10', period_end: '2026-12-10' }), today), 'active'); // 終點是今天不算逾期
  assert.equal(statusOf(row({ id: 'a', type: 'deadline', deadline: '2026-12-09' }), today), 'overdue');
});

test('projectDateItems：只列有填的日期，依日期排序，標成唯讀', () => {
  const items = projectDateItems({ launchDate: '2026-12-20', batch1Deadline: '2026-12-01', batch2Deadline: '' });
  assert.deepEqual(items.map((i) => [i.name, i.start]), [['第一批資料期限', '2026-12-01'], ['上線日', '2026-12-20']]);
  assert.ok(items.every((i) => i.derived && i.kind === 'milestone'));
  assert.deepEqual(projectDateItems({}), []);
  assert.deepEqual(projectDateItems(undefined), []);
});
