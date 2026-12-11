import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshotTasks, templateStamp } from './baseline.js';

test('snapshotTasks：里程碑用 deadline、任務用 period 欄位', () => {
  const s = snapshotTasks([
    { id: 'a', name: 'Kickoff', kind: 'milestone', deadline: '2026-12-01' },
    { id: 'b', name: '資料收集', kind: 'task', period_start: '2026-12-02', period_end: '2026-12-08', parent_id: 'p', completed: true },
  ]);
  assert.deepEqual(s[0], { id: 'a', name: 'Kickoff', kind: 'milestone', start: '2026-12-01', end: '2026-12-01', parent_id: null, completed: false });
  assert.equal(s[1].end, '2026-12-08');
  assert.equal(s[1].completed, true);
});

test('templateStamp：單一範本記 id 與版本；沒有範本記 null', () => {
  assert.deepEqual(templateStamp([{ id: 'aca', version: 2 }]), { template_id: 'aca', template_version: 2 });
  assert.deepEqual(templateStamp([{ id: 'aca', version: 2 }, { id: 'ava', version: 3 }]), { template_id: 'aca+ava', template_version: 3 });
  assert.deepEqual(templateStamp([]), { template_id: null, template_version: null });
});
