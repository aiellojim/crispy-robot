import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCalendar } from './dates.js';
import { normalizeTask } from './tree.js';
import {
  normalizeDep, downstreamIds, upstreamIds, wouldCycle, evaluateDeps, earliestStartFor, diffDeps, predOptions, validatePreds,
} from './graph.js';
import { routeFS, toPath, arrowHead } from './arrows.js';

const PLAIN = buildCalendar();
const D = (id, pred, succ, lag = 0) => ({ id, pred, succ, lag, type: 'FS' });
// A → B → C，另有 A → D、E 獨立
const chain = [D('d1', 'A', 'B'), D('d2', 'B', 'C'), D('d3', 'A', 'D')];

test('normalizeDep：欄位換名、lag 取整數、缺值當 0', () => {
  assert.deepEqual(normalizeDep({ id: 'x', predecessor_id: 'a', successor_id: 'b', lag_wd: 2, type: 'FS' }), { id: 'x', pred: 'a', succ: 'b', lag: 2, type: 'FS' });
  assert.equal(normalizeDep({ id: 'x', predecessor_id: 'a', successor_id: 'b', lag_wd: null }).lag, 0);
  assert.equal(normalizeDep({ id: 'x', predecessor_id: 'a', successor_id: 'b', lag_wd: -1 }).lag, -1);
});

test('下游／上游：含間接，不含自己', () => {
  assert.deepEqual([...downstreamIds(chain, 'A')].sort(), ['B', 'C', 'D']);
  assert.deepEqual([...downstreamIds(chain, 'B')], ['C']);
  assert.deepEqual([...downstreamIds(chain, 'C')], []);
  assert.deepEqual([...upstreamIds(chain, 'C')].sort(), ['A', 'B']);
  assert.deepEqual([...upstreamIds(chain, 'A')], []);
});

test('循環偵測：自己指自己、反向、間接都擋；無關的不擋', () => {
  assert.equal(wouldCycle(chain, 'A', 'A'), true);
  assert.equal(wouldCycle(chain, 'B', 'A'), true);  // A→B 已存在，B→A 會成圈
  assert.equal(wouldCycle(chain, 'C', 'A'), true);  // 間接：A→B→C，C→A 會成圈
  assert.equal(wouldCycle(chain, 'A', 'C'), false); // A→C 只是多一條捷徑，不是圈
  assert.equal(wouldCycle(chain, 'D', 'E'), false);
  assert.equal(wouldCycle([], 'A', 'B'), false);
});

test('已經是壞資料（本來就有圈）也不會無窮迴圈', () => {
  const bad = [D('1', 'A', 'B'), D('2', 'B', 'A')];
  assert.deepEqual([...downstreamIds(bad, 'A')], ['B']);
  assert.equal(wouldCycle(bad, 'A', 'C'), false);
});

test('evaluateDeps：前置週五結束，後續下週一開始 = 剛好符合；週五當天開始 = 違反', () => {
  const rows = new Map([
    ['A', { start: '2026-12-07', end: '2026-12-11' }], // 週一～週五
    ['B', { start: '2026-12-14', end: '2026-12-16' }], // 下週一
    ['C', { start: '2026-12-11', end: '2026-12-12' }], // 與 A 終點同一天
  ]);
  const r = evaluateDeps({ deps: [D('1', 'A', 'B'), D('2', 'A', 'C')], rowById: rows, cal: PLAIN });
  assert.equal(r[0].status, 'ok');
  assert.equal(r[0].earliest, '2026-12-14');
  assert.equal(r[1].status, 'violated');
  assert.equal(r[1].earliest, '2026-12-14');
  assert.equal(r[1].slipWd, 1); // 12/11 這個工作日早了（12/12 是週六不算）
});

test('evaluateDeps：lag 與假日', () => {
  const cal = buildCalendar({ regionRows: [{ day: '2026-12-14', kind: 'holiday' }] });
  const rows = new Map([
    ['A', { start: '2026-12-07', end: '2026-12-11' }],
    ['B', { start: '2026-12-15', end: '2026-12-16' }],
    ['C', { start: '2026-12-15', end: '2026-12-16' }],
  ]);
  const r = evaluateDeps({ deps: [D('1', 'A', 'B'), D('2', 'A', 'C', 2)], rowById: rows, cal });
  assert.equal(r[0].status, 'ok');        // 12/14 假日，最早 12/15
  assert.equal(r[0].earliest, '2026-12-15');
  assert.equal(r[1].status, 'violated');  // lag 2 → 最早 12/17
  assert.equal(r[1].earliest, '2026-12-17');
  assert.equal(r[1].slipWd, 2);
});

test('evaluateDeps：負的 lag 可以提前；沒有日期的是 unknown', () => {
  const rows = new Map([
    ['A', { start: '2026-12-07', end: '2026-12-11' }],
    ['B', { start: '2026-12-11', end: '2026-12-11' }],
    ['N', { start: null, end: null }],
  ]);
  const r = evaluateDeps({ deps: [D('1', 'A', 'B', -1), D('2', 'A', 'N'), D('3', 'N', 'B'), D('4', 'A', 'Z')], rowById: rows, cal: PLAIN });
  assert.equal(r[0].status, 'ok');
  assert.equal(r[0].earliest, '2026-12-11');
  assert.deepEqual(r.slice(1).map((x) => x.status), ['unknown', 'unknown', 'unknown']);
});

test('earliestStartFor：取最晚的那個前置；沒日期的略過', () => {
  const ends = { A: '2026-12-09', B: '2026-12-11', N: null };
  const e = earliestStartFor([{ pred: 'A', lag: 0 }, { pred: 'B', lag: 0 }, { pred: 'N', lag: 0 }], (id) => ends[id], PLAIN);
  assert.equal(e, '2026-12-14');
  assert.equal(earliestStartFor([], () => null, PLAIN), null);
  assert.equal(earliestStartFor([{ pred: 'N', lag: 0 }], (id) => ends[id], PLAIN), null);
});

test('diffDeps：新增、移除、改 lag；沒變就什麼都不做', () => {
  const existing = [D('x1', 'A', 'S', 0), D('x2', 'B', 'S', 1), D('x3', 'C', 'S', 0)];
  const d = diffDeps(existing, [{ pred: 'B', lag: 3 }, { pred: 'C', lag: 0 }, { pred: 'E', lag: 0 }]);
  assert.deepEqual(d.remove, ['x1']);
  assert.deepEqual(d.add, [{ pred: 'E', lag: 0 }]);
  assert.deepEqual(d.update, [{ id: 'x2', lag: 3 }]);
  assert.deepEqual(diffDeps(existing, [{ pred: 'A', lag: 0 }, { pred: 'B', lag: 1 }, { pred: 'C', lag: 0 }]), { remove: [], add: [], update: [] });
  assert.deepEqual(diffDeps([], []), { remove: [], add: [], update: [] });
});

const T = (id, name, kind, extra = {}) => normalizeTask({
  id, name, kind, type: kind === 'milestone' ? 'deadline' : 'period', period_start: '2026-12-07', period_end: '2026-12-08', deadline: '2026-12-07', ...extra,
});

test('predOptions：排除自己、階段、自己的下游；其餘依顯示順序', () => {
  const items = [T('P', '階段', 'phase'), T('A', 'A', 'task', { parent_id: 'P' }), T('B', 'B', 'task'), T('C', 'C', 'milestone'), T('E', 'E', 'task')];
  const deps = [D('1', 'B', 'C')]; // B → C
  const ids = (o) => o.map((x) => x.id);
  assert.deepEqual(ids(predOptions(items, deps, 'B')), ['A', 'E']);       // 不含 P(階段)、B(自己)、C(下游)
  assert.deepEqual(ids(predOptions(items, deps, 'C')), ['A', 'B', 'E']);  // C 可以選 B（本來就是）
  assert.deepEqual(ids(predOptions(items, deps, '')), ['A', 'B', 'C', 'E']); // 新增項目：只排除階段
});

test('validatePreds：階段、自己、重複、循環、沒選、lag 非整數', () => {
  const items = [T('A', 'A', 'task'), T('B', 'B', 'task'), T('C', 'C', 'task'), T('P', 'P', 'phase')];
  const deps = [D('1', 'A', 'B'), D('2', 'B', 'C')];
  const v = (preds, selfId, kind = 'task') => validatePreds({ preds, deps, selfId, kind, items });
  assert.equal(v([{ pred: 'A', lag: 0 }], 'C'), '');
  assert.equal(v([], 'C'), '');
  assert.match(v([{ pred: 'C', lag: 0 }], 'A'), /循環/);
  assert.match(v([{ pred: 'A', lag: 0 }], 'A'), /自己/);
  assert.match(v([{ pred: 'A', lag: 0 }, { pred: 'A', lag: 1 }], 'C'), /重複/);
  assert.match(v([{ pred: '', lag: 0 }], 'C'), /還沒選/);
  assert.match(v([{ pred: 'A', lag: 1.5 }], 'C'), /整數/);
  assert.match(v([{ pred: 'P', lag: 0 }], 'C'), /階段/);
  assert.match(v([{ pred: 'A', lag: 0 }], 'C', 'phase'), /階段不能設定/);
  assert.match(v([], 'A', 'phase'), /其他項目的前置/);      // A 是 B 的前置，不能變階段
  assert.equal(v([], 'C', 'phase'), '');                    // C 沒有下游，可以
  assert.equal(v([{ pred: 'A', lag: 0 }], ''), '');          // 新增項目
});

test('validatePreds：改掉自己原有的前置後，原本會成圈的選擇才是真的成圈', () => {
  const items = [T('A', 'A', 'task'), T('B', 'B', 'task')];
  const deps = [D('1', 'A', 'B')]; // B 目前的前置是 A
  // 編輯 A，把前置設成 B：A→B 已存在，所以 B→A 會成圈
  assert.match(validatePreds({ preds: [{ pred: 'B', lag: 0 }], deps, selfId: 'A', kind: 'task', items }), /循環/);
  // 編輯 B，前置維持 A：B 原有的 A→B 先拿掉再檢查，不算成圈
  assert.equal(validatePreds({ preds: [{ pred: 'A', lag: 0 }], deps, selfId: 'B', kind: 'task', items }), '');
});

test('routeFS：後面還有空間 → 三折；擠在一起 → 繞到列縫再進場', () => {
  const easy = routeFS({ x1: 100, y1: 19, x2: 200, y2: 57 });
  assert.deepEqual(easy, [[100, 19], [108, 19], [108, 57], [200, 57]]);
  const tight = routeFS({ x1: 100, y1: 19, x2: 104, y2: 57 }); // 後續在下一列，且起點在前置右端之前
  assert.deepEqual(tight, [[100, 19], [108, 19], [108, 38], [96, 38], [96, 57], [104, 57]]);
  const up = routeFS({ x1: 100, y1: 57, x2: 90, y2: 19 }); // 後續在上面的列
  assert.deepEqual(up, [[100, 57], [108, 57], [108, 76], [82, 76], [82, 19], [90, 19]]);
  assert.equal(toPath([[1, 2], [3, 4]]), 'M1 2 L3 4');
  assert.equal(arrowHead(10, 20), '10,20 5,16.5 5,23.5');
});
