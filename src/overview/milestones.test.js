import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectMilestones, milestonesInWindow } from './milestones.js';

const proj = {
  info: { products: ['ACA'], integrations: [], launchDate: '2027-01-20', batch1Deadline: '2026-12-01', batch2Deadline: '2026-12-20' },
  basicChecked: {}, faqChecked: {}, batch2Checked: {},
  tasks: [
    { kind: 'milestone', name: 'Kickoff', deadline: '2026-11-01', completed: true },
    { kind: 'milestone', name: 'UAT', deadline: '2026-12-15', completed: false },
    { kind: 'task', name: '資料收集', period_start: '2026-11-02', period_end: '2026-11-20' },
  ],
};

test('projectMilestones：只收里程碑、批次期限（有適用項目才算）、上線日，依日期排序', () => {
  const m = projectMilestones(proj, '2026-12-11');
  assert.deepEqual(m.map((x) => x.label), ['Kickoff', '第一批期限', 'UAT', '上線日']);
  assert.equal(m.find((x) => x.label === '第一批期限').overdue, true);
  assert.equal(m.find((x) => x.label === 'Kickoff').overdue, false);
});

test('milestonesInWindow：視窗外但仍逾期的會留下', () => {
  const m = projectMilestones(proj, '2026-12-11');
  const w = milestonesInWindow(m, '2026-12-11', { back: 3, ahead: 20 });
  assert.deepEqual(w.map((x) => x.label), ['第一批期限', 'UAT']);
});
