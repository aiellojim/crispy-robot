// 跨專案總覽（2026-12-11）：只看里程碑——時程裡的里程碑、批次期限、上線日。純函式，畫面在 OverviewPage.jsx。
import { taskForHealth } from '../../supabase/functions/_shared/health.js';
import { batchStatus } from '../../supabase/functions/_shared/checklist.js';

const DAY = 86400000;
const dn = (iso) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY);
export const daysBetween = (a, b) => dn(b) - dn(a);
export const addDays = (iso, n) => new Date((dn(iso) + n) * DAY).toISOString().slice(0, 10);

/**
 * 一個專案的里程碑（含已完成、已逾期），依日期排序。
 * @returns {{ date:string, label:string, kind:'launch'|'batch'|'milestone', done:boolean, overdue:boolean }[]}
 */
export function projectMilestones(proj, today) {
  const info = proj.info || {};
  const b = batchStatus(info.products || [], info.integrations || [], { basic: proj.basicChecked, faq: proj.faqChecked, batch2: proj.batch2Checked });
  const launched = !!info.launchDate && String(info.launchDate).slice(0, 10) < today;
  const out = [];
  const push = (date, label, kind, done) => {
    if (!date) return;
    const d = String(date).slice(0, 10);
    out.push({ date: d, label, kind, done, overdue: !done && d < today && !(kind === 'batch' && launched) }); // 已上線的專案不再標批次逾期
  };
  push(info.launchDate, '上線日', 'launch', false);
  if (b.batch1.applicable) push(info.batch1Deadline, '第一批期限', 'batch', b.batch1.done);
  if (b.batch2.applicable) push(info.batch2Deadline, '第二批期限', 'batch', b.batch2.done);
  for (const t of proj.tasks || []) {
    const n = taskForHealth(t);
    if (n.kind === 'milestone' && n.start) push(n.start, n.name, 'milestone', n.completed);
  }
  // 上線日當天之後就算達成，不標逾期
  for (const m of out) if (m.kind === 'launch' && m.date < today) { m.done = true; m.overdue = false; }
  return out.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
}

/** 視窗內要畫的里程碑：[today - back, today + ahead]，另外把視窗之前仍未完成的逾期項目一起帶進來（畫在左緣）。 */
export function milestonesInWindow(list, today, { back = 14, ahead = 90 } = {}) {
  const from = addDays(today, -back), to = addDays(today, ahead);
  return list.filter((m) => (m.date >= from && m.date <= to) || (m.overdue && m.date < from));
}
