import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRange, dayIndex, monthSegments, weekTicks, uncoveredYears, localTodayIso } from './layout.js';
import { fromDayNumber, weekdayOf, buildCalendar } from './dates.js';

test('computeRange：起點週一、終點週日、涵蓋所有日期與今天', () => {
  const r = computeRange(['2026-12-10', '2026-12-30'], '2026-12-07');
  assert.equal(weekdayOf(fromDayNumber(r.startN)), 1);
  assert.equal(weekdayOf(fromDayNumber(r.endN)), 0);
  assert.ok(fromDayNumber(r.startN) <= '2026-12-04');
  assert.ok(fromDayNumber(r.endN) >= '2027-01-09');
  assert.equal(r.days % 7, 0);
});

test('computeRange：沒有日期時以今天為中心，至少 4 週', () => {
  const r = computeRange([], '2026-12-07');
  assert.ok(r.days >= 28);
  assert.ok(dayIndex(r, '2026-12-07') > 0 && dayIndex(r, '2026-12-07') < r.days);
});

test('computeRange：全部日期都在過去時，今天仍在範圍內', () => {
  const r = computeRange(['2026-01-05'], '2026-12-07');
  const i = dayIndex(r, '2026-12-07');
  assert.ok(i >= 0 && i < r.days);
});

test('monthSegments 的格數加總 = 總天數', () => {
  const r = computeRange(['2026-11-20', '2027-01-15'], '2026-12-07');
  const segs = monthSegments(r);
  assert.equal(segs.reduce((a, s) => a + s.len, 0), r.days);
  assert.deepEqual(segs.map((s) => s.key).slice(0, 3), ['2026-11', '2026-12', '2027-01'].slice(0, segs.length >= 3 ? 3 : segs.length));
});

test('weekTicks：每 7 天一格、標籤為週一日期', () => {
  const r = computeRange(['2026-12-10'], '2026-12-07');
  const t = weekTicks(r);
  assert.equal(t.length, r.days / 7);
  assert.ok(t.every((x) => weekdayOf(x.iso) === 1));
  assert.equal(t[0].idx, 0);
});

test('uncoveredYears：找出日曆沒涵蓋的年份', () => {
  const cal = buildCalendar({ coveredYears: [2026, 2027] });
  const r = computeRange(['2027-12-20', '2028-01-20'], '2027-12-01');
  assert.deepEqual(uncoveredYears(r, cal), [2028]);
  assert.deepEqual(uncoveredYears(computeRange(['2026-12-10'], '2026-12-07'), cal), []);
});

test('localTodayIso：使用本地日期', () => {
  assert.equal(localTodayIso(new Date(2026, 11, 7, 23, 59)), '2026-12-07');
  assert.equal(localTodayIso(new Date(2026, 0, 1, 0, 0)), '2026-01-01');
});
