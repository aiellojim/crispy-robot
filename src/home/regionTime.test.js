import test from 'node:test';
import assert from 'node:assert/strict';
import { regionTime, subsolar } from './regionTime.js';

test('regionTime：當地時間與是否上班時間', () => {
  const now = new Date('2026-12-22T02:30:00Z'); // 週二
  assert.deepEqual(regionTime('台灣', now), { text: '10:30', city: '', working: true });
  assert.deepEqual(regionTime('美國', now), { text: '21:30', city: '紐約', working: false });
  assert.equal(regionTime('台灣', new Date('2026-12-26T02:30:00Z')).working, false); // 週六
  assert.equal(regionTime('火星', now), null);
});
test('subsolar：正午經度與冬夏至緯度', () => {
  const w = subsolar(new Date('2026-12-21T12:00:00Z'));
  assert.ok(Math.abs(w.lon) < 2 && w.lat < -23);
  const s = subsolar(new Date('2026-06-21T04:00:00Z'));
  assert.ok(Math.abs(s.lon - 120) < 2 && s.lat > 23);
});
