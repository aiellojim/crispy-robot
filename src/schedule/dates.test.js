import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalendar, addWorkdays, workdaysBetween, snapForward, snapBackward,
  endFromStart, startFromEnd, durationFromRange, fsEarliestStart, weekdayOf, toDayNumber, fromDayNumber,
} from './dates.js';

const H = (...days) => days.map((day) => ({ day, kind: 'holiday' }));

// 與 work_calendars 種子資料（2026-12-07 匯入）相同的片段
const TW = buildCalendar({
  coveredYears: [2026, 2027],
  regionRows: H('2026-02-16','2026-02-17','2026-02-18','2026-02-19','2026-02-20','2026-02-27','2026-04-03','2026-04-06',
                '2027-02-04','2027-02-05','2027-02-08','2027-02-09','2027-02-10','2027-03-01'),
});
const SG = buildCalendar({ regionRows: H('2026-05-01', '2026-05-27', '2026-06-01', '2026-08-10') });
const JP = buildCalendar({ regionRows: H('2026-04-29', '2026-05-04', '2026-05-05', '2026-05-06', '2026-09-21', '2026-09-22', '2026-09-23') });
const PLAIN = buildCalendar();

test('日期轉換來回一致，且拒絕不存在的日期', () => {
  assert.equal(fromDayNumber(toDayNumber('2026-12-07')), '2026-12-07');
  assert.equal(fromDayNumber(toDayNumber('2028-02-29')), '2028-02-29');
  assert.throws(() => toDayNumber('2027-02-29'));
  assert.throws(() => toDayNumber('2026-1-7'));
  assert.equal(weekdayOf('2026-12-07'), 1); // 週一
});

test('只有週末時：週五 +1 = 下週一；週一 -1 = 上週五', () => {
  assert.equal(addWorkdays('2026-12-04', 1, PLAIN), '2026-12-07');
  assert.equal(addWorkdays('2026-12-07', -1, PLAIN), '2026-12-04');
  assert.equal(addWorkdays('2026-12-07', 5, PLAIN), '2026-12-14');
  assert.equal(addWorkdays('2026-12-07', 0, PLAIN), '2026-12-07');
  assert.equal(addWorkdays('2026-12-05', 0, PLAIN), '2026-12-07'); // 週六 → 下個工作日
});

test('台灣 2026 春節（2/14–2/22 連假）：2/13 +1 = 2/23', () => {
  assert.equal(addWorkdays('2026-02-13', 1, TW), '2026-02-23');
  assert.equal(addWorkdays('2026-02-23', -1, TW), '2026-02-13');
});

test('台灣 2026 春節區間工作日數（逐日驗算）', () => {
  // 2/9(一)–2/13(五) 5 天；2/16–2/20 全休；2/23(一)–2/26(四) 4 天；2/27 補假休 → 共 9
  assert.equal(workdaysBetween('2026-02-09', '2026-02-27', TW), 9);
});

test('台灣 2027 春節（2/4–2/10）：2/3 +1 = 2/11', () => {
  assert.equal(addWorkdays('2027-02-03', 1, TW), '2027-02-11');
});

test('新加坡 2026：5/29(五) +1 = 6/2（6/1 Vesak 補假）', () => {
  assert.equal(addWorkdays('2026-05-29', 1, SG), '2026-06-02');
});

test('日本 2026 黃金週：4/28 +1 = 4/30；5/1 +1 = 5/7', () => {
  assert.equal(addWorkdays('2026-04-28', 1, JP), '2026-04-30');
  assert.equal(addWorkdays('2026-05-01', 1, JP), '2026-05-07');
});

test('日本 2026 銀週（9/19–9/23 全休）：9/18 +1 = 9/24', () => {
  assert.equal(addWorkdays('2026-09-18', 1, JP), '2026-09-24');
});

test('專案自訂休息日覆蓋地區日曆：封館日、以及把假日改回上班', () => {
  const cal = buildCalendar({
    regionRows: H('2026-12-25'),
    projectRows: [{ day: '2026-12-10', kind: 'holiday' }, { day: '2026-12-25', kind: 'workday' }],
  });
  assert.equal(cal.isWorkday('2026-12-10'), false);
  assert.equal(cal.isWorkday('2026-12-25'), true);
  assert.equal(addWorkdays('2026-12-09', 1, cal), '2026-12-11');
});

test('補班日：週六被標成 workday 時算上班', () => {
  const cal = buildCalendar({ regionRows: [{ day: '2026-12-12', kind: 'workday' }] });
  assert.equal(cal.isWorkday('2026-12-12'), true);
  assert.equal(addWorkdays('2026-12-11', 1, cal), '2026-12-12');
  assert.equal(addWorkdays('2026-12-12', 1, cal), '2026-12-14');
});

test('endFromStart／startFromEnd：含起日、里程碑長度 0', () => {
  assert.deepEqual(endFromStart('2026-12-07', 3, PLAIN), { start: '2026-12-07', end: '2026-12-09' });
  assert.deepEqual(endFromStart('2026-12-07', 1, PLAIN), { start: '2026-12-07', end: '2026-12-07' });
  assert.deepEqual(endFromStart('2026-12-07', 0, PLAIN), { start: '2026-12-07', end: '2026-12-07' });
  assert.deepEqual(endFromStart('2026-12-04', 3, PLAIN), { start: '2026-12-04', end: '2026-12-08' }); // 五、一、二
  assert.deepEqual(endFromStart('2026-12-05', 2, PLAIN), { start: '2026-12-07', end: '2026-12-08' }); // 週六起 → 順延
  assert.deepEqual(startFromEnd('2026-12-08', 3, PLAIN), { start: '2026-12-04', end: '2026-12-08' });
  assert.deepEqual(startFromEnd('2026-12-06', 1, PLAIN), { start: '2026-12-04', end: '2026-12-04' }); // 週日終點 → 往前
});

test('endFromStart 與 durationFromRange 互為反運算（台灣春節跨區間）', () => {
  const { start, end } = endFromStart('2026-02-11', 6, TW);
  assert.equal(start, '2026-02-11');
  assert.equal(end, '2026-02-25'); // 11,12,13 | 23,24,25
  assert.equal(durationFromRange(start, end, TW), 6);
});

test('FS + lag', () => {
  assert.equal(fsEarliestStart('2026-12-04', 0, PLAIN), '2026-12-07');
  assert.equal(fsEarliestStart('2026-12-04', 2, PLAIN), '2026-12-09');
  assert.equal(fsEarliestStart('2026-12-09', -1, PLAIN), '2026-12-09'); // 提前 1 天 = 與前置終點同一天
  assert.equal(fsEarliestStart('2026-02-13', 0, TW), '2026-02-23');
});

test('snapForward／snapBackward', () => {
  assert.equal(snapForward('2026-02-16', TW), '2026-02-23');
  assert.equal(snapBackward('2026-02-22', TW), '2026-02-13');
  assert.equal(snapForward('2026-12-07', TW), '2026-12-07');
});

test('日曆涵蓋年份：超出資料範圍要能被偵測', () => {
  assert.equal(TW.covers('2027-12-31'), true);
  assert.equal(TW.covers('2028-01-03'), false);
  assert.equal(PLAIN.covers('2099-01-01'), true); // 沒有指定涵蓋年份 = 不檢查
});

test('參數檢查', () => {
  assert.throws(() => addWorkdays('2026-12-07', 1.5, PLAIN));
  assert.throws(() => endFromStart('2026-12-07', -1, PLAIN));
  assert.throws(() => endFromStart('2026-12-07', 2.5, PLAIN));
});
