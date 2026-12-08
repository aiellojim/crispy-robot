import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCalendar } from './dates.js';
import { normalizeTask } from './tree.js';
import {
  newForm, formFromTask, applyKind, applyDateEdit, validateForm, buildDbRow, toStateTask,
  descendantIds, parentOptions, nextSortOrder, moveSibling,
} from './taskModel.js';

const H = (...days) => days.map((day) => ({ day, kind: 'holiday' }));
const CAL = buildCalendar({ regionRows: H('2026-12-25') });
const item = (o) => normalizeTask({ type: 'period', ...o });

test('newForm：預設任務、內部、起日順延到工作日、長度 1', () => {
  const f = newForm({ today: '2026-12-05', cal: CAL }); // 週六
  assert.deepEqual([f.kind, f.isInternal, f.start, f.end, f.duration], ['task', true, '2026-12-07', '2026-12-07', 1]);
  assert.equal(newForm({ today: '2026-12-07', cal: CAL, parentId: 'p' }).parentId, 'p');
});

test('formFromTask：長度由起訖日重算；舊的 deadline 任務是里程碑', () => {
  const t = formFromTask({ id: 'a', name: 'x', type: 'period', period_start: '2026-12-21', period_end: '2026-12-29', is_internal: false }, CAL);
  assert.deepEqual([t.kind, t.duration, t.isInternal], ['task', 6, false]); // 12/21–12/24 與 12/28–12/29，12/25 假日
  const m = formFromTask({ id: 'b', name: 'y', type: 'deadline', deadline: '2026-12-10' }, CAL);
  assert.deepEqual([m.kind, m.start, m.end, m.duration], ['milestone', '2026-12-10', '2026-12-10', '']);
  const u = formFromTask({ id: 'c', name: 'z', type: 'period', duration_wd: 3 }, CAL);
  assert.deepEqual([u.start, u.duration], ['', 3]);
});

test('applyDateEdit：改起日 → 終點依長度推；起日在週末會順延並提示', () => {
  const base = { ...newForm({ today: '2026-12-07', cal: CAL }), duration: 3 };
  const a = applyDateEdit(base, 'start', '2026-12-09', CAL);
  assert.deepEqual([a.form.start, a.form.end, a.notice], ['2026-12-09', '2026-12-11', '']);
  const b = applyDateEdit(base, 'start', '2026-12-12', CAL); // 週六
  assert.equal(b.form.start, '2026-12-14');
  assert.match(b.notice, /順延到 2026-12-14/);
  assert.equal(applyDateEdit(base, 'start', '', CAL).form.end, '');
});

test('applyDateEdit：改長度 → 終點跨假日；非法長度不動', () => {
  const base = { ...newForm({ today: '2026-12-24', cal: CAL }), duration: 1 };
  const a = applyDateEdit(base, 'duration', '2', CAL);
  assert.deepEqual([a.form.duration, a.form.end], [2, '2026-12-28']); // 12/24、跳過 12/25 假日與週末 → 12/28
  assert.equal(applyDateEdit(base, 'duration', '0', CAL).form.duration, 1);
  assert.equal(applyDateEdit(base, 'duration', '1.5', CAL).form.duration, 1);
  const cleared = applyDateEdit(base, 'duration', '', CAL);
  assert.equal(cleared.form.duration, '');
  assert.equal(cleared.form.end, base.end);
});

test('applyDateEdit：改終點 → 長度重算；終點早於起日或落在非工作日會修正', () => {
  const base = { ...newForm({ today: '2026-12-21', cal: CAL }), duration: 1 };
  const a = applyDateEdit(base, 'end', '2026-12-29', CAL);
  assert.deepEqual([a.form.end, a.form.duration], ['2026-12-29', 6]);
  const b = applyDateEdit(base, 'end', '2026-12-10', CAL);
  assert.deepEqual([b.form.end, b.form.duration], ['2026-12-21', 1]);
  assert.match(b.notice, /不能早於起日/);
  const c = applyDateEdit(base, 'end', '2026-12-26', CAL); // 週六 → 往前到 12/24（12/25 假日）
  assert.equal(c.form.end, '2026-12-24');
  assert.match(c.notice, /不是工作日/);
});

test('applyDateEdit：里程碑只有一個日期，不自動順延只提示', () => {
  const m = applyKind(newForm({ today: '2026-12-07', cal: CAL }), 'milestone');
  assert.deepEqual([m.kind, m.duration, m.end], ['milestone', '', '2026-12-07']);
  const r = applyDateEdit(m, 'start', '2026-12-26', CAL);
  assert.deepEqual([r.form.start, r.form.end], ['2026-12-26', '2026-12-26']);
  assert.match(r.notice, /不是工作日/);
});

test('applyKind：里程碑 ↔ 任務', () => {
  const t = newForm({ today: '2026-12-07', cal: CAL });
  const m = applyKind(t, 'milestone');
  const back = applyKind(m, 'task');
  assert.deepEqual([back.kind, back.duration, back.end], ['task', 1, '2026-12-07']);
  assert.equal(applyKind(t, 'phase').kind, 'phase');
});

test('validateForm', () => {
  const f = newForm({ today: '2026-12-07', cal: CAL });
  assert.equal(validateForm(f), '請輸入名稱');
  assert.equal(validateForm({ ...f, name: ' 設定 ' }), '');
  assert.equal(validateForm({ ...f, name: 'x', start: '2026-12-10', end: '2026-12-09' }), '終點不能早於起日');
});

test('buildDbRow：任務用 period 欄位、里程碑用 deadline，行事曆與推播讀得到', () => {
  const f = { ...newForm({ today: '2026-12-07', cal: CAL }), name: ' 設定 ', duration: 3, end: '2026-12-09', progress: 40, pic: ' Amy ' };
  const r = buildDbRow(f, { projectId: 'p1', sortOrder: 20, id: 'id1' });
  assert.deepEqual(
    [r.type, r.deadline, r.period_start, r.period_end, r.kind, r.name, r.pic, r.duration_wd, r.completed, r.is_internal, r.sort_order, r.parent_id],
    ['period', null, '2026-12-07', '2026-12-09', 'task', '設定', 'Amy', 3, false, true, 20, null],
  );
  const m = buildDbRow(applyKind({ ...f, parentId: 'ph' }, 'milestone'), { projectId: 'p1', sortOrder: 30, id: 'id2' });
  assert.deepEqual([m.type, m.deadline, m.period_start, m.period_end, m.duration_wd, m.parent_id], ['deadline', '2026-12-07', null, null, null, 'ph']);
  const done = buildDbRow({ ...f, progress: 100 }, { projectId: 'p1', sortOrder: 1, id: 'id3' });
  assert.equal(done.completed, true);
  assert.equal(buildDbRow({ ...f, progress: 250 }, { projectId: 'p1', sortOrder: 1, id: 'x' }).progress, 100);
  assert.equal(buildDbRow({ ...f, start: '', end: '', duration: '' }, { projectId: 'p1', sortOrder: 1, id: 'x' }).period_start, null);
});

test('buildDbRow → toStateTask：空日期轉成空字串，與 App 載入的格式一致', () => {
  const m = buildDbRow({ ...applyKind(newForm({ today: '2026-12-07', cal: CAL }), 'milestone'), name: 'a' }, { projectId: 'p', sortOrder: 1, id: 'i' });
  const s = toStateTask(m);
  assert.deepEqual([s.period_start, s.period_end, s.deadline, s.pic], ['', '', '2026-12-07', '']);
});

test('descendantIds／parentOptions：不能選自己或自己的後代當上層', () => {
  const items = [item({ id: 'p', kind: 'phase', sort_order: 1 }), item({ id: 'c', parent_id: 'p', sort_order: 1 }), item({ id: 'g', parent_id: 'c', sort_order: 1 }), item({ id: 'x', sort_order: 2 })];
  assert.deepEqual([...descendantIds(items, 'p')].sort(), ['c', 'g']);
  assert.deepEqual(parentOptions(items, 'c').map((o) => o.id), ['p', 'x']);
  assert.deepEqual(parentOptions(items, null).map((o) => o.id), ['p', 'c', 'g', 'x']);
  assert.ok(parentOptions(items, null).find((o) => o.id === 'c').label.startsWith('　'));
});

test('nextSortOrder：同層最後一個 + 10', () => {
  const items = [item({ id: 'a', sort_order: 10 }), item({ id: 'b', sort_order: 30 }), item({ id: 'c', parent_id: 'a', sort_order: 5 })];
  assert.equal(nextSortOrder(items, ''), 40);
  assert.equal(nextSortOrder(items, 'a'), 15);
  assert.equal(nextSortOrder(items, 'b'), 10);
});

test('moveSibling：同層交換、整層重新編號、邊界不動、不影響別層', () => {
  const items = [item({ id: 'a', sort_order: 10 }), item({ id: 'b', sort_order: 20 }), item({ id: 'c', sort_order: 30 }), item({ id: 'k', parent_id: 'a', sort_order: 10 })];
  assert.deepEqual(moveSibling(items, 'b', -1), [{ id: 'b', sort_order: 10 }, { id: 'a', sort_order: 20 }]);
  assert.deepEqual(moveSibling(items, 'b', 1), [{ id: 'c', sort_order: 20 }, { id: 'b', sort_order: 30 }]);
  assert.deepEqual(moveSibling(items, 'a', -1), []);
  assert.deepEqual(moveSibling(items, 'c', 1), []);
  assert.deepEqual(moveSibling(items, 'k', 1), []);
  const ties = [item({ id: 'a', sort_order: 0 }), item({ id: 'b', sort_order: 0 }), item({ id: 'c', sort_order: 0 })];
  assert.deepEqual(moveSibling(ties, 'c', -1), [{ id: 'a', sort_order: 10 }, { id: 'c', sort_order: 20 }, { id: 'b', sort_order: 30 }]);
});
