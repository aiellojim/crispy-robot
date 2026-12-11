import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCalendar } from './dates.js';
import { normalizeTask, buildRows } from './tree.js';
import {
  newForm, formFromTask, applyKind, applyDateEdit, validateForm, buildDbRow, toStateTask,
  descendantIds, parentOptions, nextSortOrder, moveSibling, planDrag, patchOf, undoPatchOf, statePatch,
} from './taskModel.js';

const H = (...days) => days.map((day) => ({ day, kind: 'holiday' }));
const CAL = buildCalendar({ regionRows: H('2026-12-25') });
const item = (o) => normalizeTask({ type: 'period', ...o });

test('newForm：預設任務、客戶可見、起日順延到工作日、長度 1', () => {
  const f = newForm({ today: '2026-12-05', cal: CAL }); // 週六
  assert.deepEqual([f.kind, f.isInternal, f.start, f.end, f.duration], ['task', false, '2026-12-07', '2026-12-07', 1]);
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
    ['period', null, '2026-12-07', '2026-12-09', 'task', '設定', 'Amy', 3, false, false, 20, null], // is_internal：新增預設客戶可見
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

// ─── 拖曳 ───
const drag = (items, id, mode, delta) => planDrag({ items, rows: buildRows(items), id, mode, delta, cal: CAL });
const T1 = () => [item({ id: 't', period_start: '2026-12-14', period_end: '2026-12-16' })]; // 週一～週三，3 個工作日
const brief = (r) => r.map((e) => [e.id, e.start, e.end, e.duration]);

test('planDrag 移動任務：長度不變，落在週末依方向對齊', () => {
  assert.deepEqual(brief(drag(T1(), 't', 'move', 1)), [['t', '2026-12-15', '2026-12-17', 3]]);
  assert.deepEqual(brief(drag(T1(), 't', 'move', 5)), [['t', '2026-12-21', '2026-12-23', 3]]); // 12/19 週六 → 往後 12/21
  assert.deepEqual(brief(drag(T1(), 't', 'move', -1)), [['t', '2026-12-11', '2026-12-15', 3]]); // 12/13 週日 → 往前 12/11
  assert.deepEqual(drag(T1(), 't', 'move', 0), []);
});

test('planDrag 移動任務：跨假日時長度仍是同樣的工作日數', () => {
  const items = [item({ id: 't', period_start: '2026-12-22', period_end: '2026-12-24' })];
  assert.deepEqual(brief(drag(items, 't', 'move', 1)), [['t', '2026-12-23', '2026-12-28', 3]]); // 12/23、12/24、(12/25 假日、週末)、12/28
});

test('planDrag 調整右端：重算長度；不能早於起日', () => {
  assert.deepEqual(brief(drag(T1(), 't', 'end', 1)), [['t', '2026-12-14', '2026-12-17', 4]]);
  assert.deepEqual(brief(drag(T1(), 't', 'end', 3)), [['t', '2026-12-14', '2026-12-21', 6]]); // 12/19 週六 → 12/21
  assert.deepEqual(brief(drag(T1(), 't', 'end', -3)), [['t', '2026-12-14', '2026-12-14', 1]]); // 夾在起日
  assert.deepEqual(brief(drag(T1(), 't', 'end', -1)), [['t', '2026-12-14', '2026-12-15', 2]]);
});

test('planDrag 調整左端：終點不動；不能晚於終點', () => {
  assert.deepEqual(brief(drag(T1(), 't', 'start', 1)), [['t', '2026-12-15', '2026-12-16', 2]]);
  assert.deepEqual(brief(drag(T1(), 't', 'start', -3)), [['t', '2026-12-11', '2026-12-16', 4]]); // 12/11 週五
  assert.deepEqual(brief(drag(T1(), 't', 'start', 10)), [['t', '2026-12-16', '2026-12-16', 1]]); // 夾在終點
});

test('planDrag 里程碑', () => {
  const items = [item({ id: 'm', type: 'deadline', deadline: '2026-12-10' })];
  assert.deepEqual(brief(drag(items, 'm', 'move', 1)), [['m', '2026-12-11', '2026-12-11', null]]);
  assert.deepEqual(brief(drag(items, 'm', 'move', 2)), [['m', '2026-12-14', '2026-12-14', null]]); // 週六 → 週一
  assert.deepEqual(brief(drag(items, 'm', 'move', -2)), [['m', '2026-12-08', '2026-12-08', null]]);
});

test('planDrag 階段：底下有日期的項目一起平移相同的工作日數；彙總階段本身不寫入', () => {
  const items = [
    item({ id: 'p', kind: 'phase', sort_order: 1 }),
    item({ id: 'c1', parent_id: 'p', period_start: '2026-12-14', period_end: '2026-12-16', sort_order: 1 }),
    item({ id: 'c2', parent_id: 'p', period_start: '2026-12-21', period_end: '2026-12-24', sort_order: 2 }),
    item({ id: 'm', parent_id: 'p', type: 'deadline', deadline: '2026-12-28', sort_order: 3 }),
    item({ id: 'x', sort_order: 2, period_start: '2026-12-14', period_end: '2026-12-15' }),
    item({ id: 'u', parent_id: 'p', sort_order: 4 }), // 沒日期
  ];
  const r = drag(items, 'p', 'move', 7); // 階段起點 12/14 → 12/21，平移 5 個工作日
  assert.deepEqual(brief(r), [
    ['c1', '2026-12-21', '2026-12-23', 3],
    ['c2', '2026-12-29', '2027-01-01', 4],
    ['m', '2027-01-04', '2027-01-04', null],
  ]);
  const back = drag(items, 'p', 'move', -7); // 往前：12/7，平移 -5
  assert.equal(back.find((e) => e.id === 'c1').start, '2026-12-07');
  assert.ok(!r.find((e) => e.id === 'p') && !r.find((e) => e.id === 'x') && !r.find((e) => e.id === 'u'));
});

test('planDrag 階段自己有日期時，自己也跟著移動', () => {
  const items = [
    item({ id: 'p', kind: 'phase', period_start: '2026-12-14', period_end: '2026-12-18' }),
    item({ id: 'c', parent_id: 'p', period_start: '2026-12-15', period_end: '2026-12-16' }),
  ];
  assert.deepEqual(brief(drag(items, 'p', 'move', 7)).map((e) => e[0]).sort(), ['c', 'p']);
});

test('planDrag 無日期或找不到：不動', () => {
  assert.deepEqual(drag([item({ id: 'u' })], 'u', 'move', 3), []);
  assert.deepEqual(drag(T1(), 'nope', 'move', 3), []);
});

test('patchOf／undoPatchOf／statePatch', () => {
  assert.deepEqual(patchOf({ kind: 'milestone', start: '2026-12-10', end: '2026-12-10', duration: null }), { deadline: '2026-12-10' });
  assert.deepEqual(patchOf({ kind: 'task', start: '2026-12-14', end: '2026-12-16', duration: 3 }), { period_start: '2026-12-14', period_end: '2026-12-16', duration_wd: 3 });
  assert.deepEqual(undoPatchOf({ period_start: '', period_end: '', duration_wd: undefined }, 'task'), { period_start: null, period_end: null, duration_wd: null });
  assert.deepEqual(undoPatchOf({ deadline: '2026-12-10' }, 'milestone'), { deadline: '2026-12-10' });
  assert.deepEqual(statePatch({ period_start: null, period_end: '2026-12-16', duration_wd: null }), { period_start: '', period_end: '2026-12-16', duration_wd: null });
});

test('applyKind：新增表單切到階段會清空日期；切回任務還原預設；既有項目不動', () => {
  const f0 = newForm({ today: '2026-12-08', cal: CAL });
  const ph = applyKind(f0, 'phase');
  assert.deepEqual([ph.kind, ph.start, ph.duration, ph.end], ['phase', '', '', '']);
  const back = applyKind(ph, 'task');
  assert.deepEqual([back.kind, back.start, back.duration, back.end], ['task', '2026-12-08', 1, '2026-12-08']);
  const ms = applyKind(ph, 'milestone');
  assert.deepEqual([ms.start, ms.end, ms.duration], ['2026-12-08', '2026-12-08', '']);
  const exist = { ...f0, id: 'x', start: '2026-12-14', duration: 3, end: '2026-12-16' };
  assert.deepEqual(applyKind(exist, 'phase').start, '2026-12-14');
});

test('buildDbRow：「等誰」換對象或第一次存才從今天起算，沒換就保留原起算日', () => {
  const f = { ...newForm({ today: '2026-12-07', cal: CAL }), name: 'a' };
  const opt = { projectId: 'p', sortOrder: 1, id: 'i', today: '2026-12-11' };
  assert.ok(!('waiting_on' in buildDbRow(f, opt))); // 沒設定過就不送，不會蓋掉、也不需要欄位存在
  assert.equal(buildDbRow({ ...f, waitingOn: '', waitingOnOrig: 'rd' }, opt).waiting_on, null);
  const changed = buildDbRow({ ...f, waitingOn: 'hotel', waitingOnOrig: 'rd', waitingSince: '2026-12-01' }, opt);
  assert.equal(changed.waiting_since, '2026-12-11');
  const same = buildDbRow({ ...f, waitingOn: 'hotel', waitingOnOrig: 'hotel', waitingSince: '2026-12-01' }, opt);
  assert.equal(same.waiting_since, '2026-12-01');
  const tplDefault = buildDbRow({ ...f, waitingOn: 'hotel', waitingOnOrig: 'hotel', waitingSince: '' }, opt);
  assert.equal(tplDefault.waiting_since, '2026-12-11');
});
