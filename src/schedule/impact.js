// 影響分析（Phase 2c）：純函式、無相依。
// 點選一個任務／里程碑後：
//   members   ＝ 它自己 ＋ 所有下游（沿 FS 相依一路往後）
//   edgeIds   ＝ 這些項目之間的相依（箭頭高亮用）
//   moves     ＝ 若它「逾期且未完成」，假設今天完成（今天不是工作日就取前一個工作日），下游會被推到哪裡、延後幾個工作日
// 延後的算法就是 2b 的 planCascade（只往後推、長度不變、已完成的不動），只是不寫入。
// 只列「因為這個任務才延後」的項目：先算一次「它維持原日期」的結果當基準，與基準相同的（例如本來就違反相依而要順延的）不算在它頭上。
import { toDayNumber, fromDayNumber, workdaysBetween, snapBackward } from './dates.js';
import { downstreamIds } from './graph.js';
import { planCascade } from './cascade.js';

/**
 * @param {object} a
 * @param {string} a.id      被點選的項目
 * @param {Array}  a.items   normalizeTask 後的項目
 * @param {Array}  a.deps    normalizeDep 後的相依
 * @param {object} a.cal     buildCalendar 的結果
 * @param {string} a.today   YYYY-MM-DD
 * @returns {null|{ id, name, downstream: Set, members: Set, edgeIds: Set, overdue: boolean, assumedEnd: string|null,
 *                  moves: Array, keptDone: Array, error: null|'cycle', maxShift: number }}
 *   moves 的元素同 planCascade：{ id, name, kind, from, to, duration, shiftWd }，from ＝ 不延後時的預計位置
 */
export function impactOf({ id, items, deps, cal, today }) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const it = byId.get(id);
  if (!it || it.kind === 'phase') return null;
  const ok = (x) => { const t = byId.get(x); return !!t && t.kind !== 'phase'; };
  const live = deps.filter((d) => ok(d.pred) && ok(d.succ));
  const downstream = downstreamIds(live, id);
  const members = new Set([id, ...downstream]);
  const edgeIds = new Set(live.filter((d) => members.has(d.pred) && downstream.has(d.succ)).map((d) => d.id));

  const overdue = !it.completed && !!it.end && it.end < today;
  const assumedEnd = overdue ? snapBackward(today, cal) : null;
  let moves = [], keptDone = [], error = null;
  if (overdue && downstream.size && assumedEnd > it.end) {
    const run = (end) => planCascade({ items, deps, changes: new Map([[id, { start: it.start, end }]]), cal });
    const after = run(assumedEnd);
    const base = run(it.end);
    error = after.error;
    const baseById = new Map(base.moves.map((m) => [m.id, m]));
    for (const m of after.moves) {
      const from = baseById.get(m.id)?.to ?? m.from;
      if (from.start === m.to.start && from.end === m.to.end) continue;
      moves.push({ ...m, from, shiftWd: workdaysBetween(fromDayNumber(toDayNumber(from.start) + 1), m.to.start, cal) });
    }
    keptDone = after.keptDone.filter((k) => !base.keptDone.some((x) => x.id === k.id));
  }
  return { id, name: it.name, downstream, members, edgeIds, overdue, assumedEnd, moves, keptDone, error, maxShift: moves.reduce((a, m) => Math.max(a, m.shiftWd), 0) };
}
