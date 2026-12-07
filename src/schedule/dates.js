// 工作日運算（專案時程用）。純函式、無相依；前端與之後的 RPC 規則以本檔為準。
//
// 日期一律用 'YYYY-MM-DD' 字串，內部以 UTC 的「第幾天」整數運算，避免時區與夏令時間造成差一天。
// 週末固定週六、週日；平日休息日（假日／補假）與週末補班日由 buildCalendar() 傳入。
//
// 約定：
//  - 任務長度 duration_wd 以「工作日」計，含起始日：起日 = 週一、長度 3 → 終點 = 週三。
//  - 里程碑長度 0，起訖同一天。
//  - addWorkdays(d, n)：從 d 往後（n>0）或往前（n<0）數 n 個工作日，d 本身不算。
//  - 相依 FS + lag：後續任務最早起日 = addWorkdays(前置終點, 1 + lag)；lag=0 就是前置終點的下一個工作日。
//
// 日曆資料有涵蓋年份限制（work_calendars 目前只有 2026–2027）。超出範圍的日期仍會照「只排除週末」計算，
// 但 calendar.covers(date) 會回傳 false，呼叫端要顯示警告，不能默默用錯的日曆排程。

const MS_PER_DAY = 86400000;
const MAX_SCAN = 3660; // 連續找不到工作日的保護上限（約十年）；正常資料不會碰到

export function toDayNumber(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`日期格式錯誤（需要 YYYY-MM-DD）：${iso}`);
  const y = +m[1], mo = +m[2], d = +m[3];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    throw new Error(`不存在的日期：${iso}`);
  }
  return Math.round(t / MS_PER_DAY);
}

export function fromDayNumber(n) {
  const dt = new Date(n * MS_PER_DAY);
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

// 週日 0 … 週六 6
export function weekdayOf(iso) {
  return new Date(toDayNumber(iso) * MS_PER_DAY).getUTCDay();
}

/**
 * 建立日曆。
 * @param {object} opts
 * @param {Array<{day:string, kind:'holiday'|'workday'}>} [opts.regionRows]   work_calendars 該地區的列
 * @param {Array<{day:string, kind:'holiday'|'workday'}>} [opts.projectRows]  project_non_working_days 該專案的列（同一天時覆蓋地區）
 * @param {number[]} [opts.coveredYears]  日曆資料有涵蓋的年份（例如 [2026, 2027]）；省略表示不檢查
 */
export function buildCalendar({ regionRows = [], projectRows = [], coveredYears = null } = {}) {
  const override = new Map(); // dayNumber → 'holiday' | 'workday'
  for (const r of regionRows) override.set(toDayNumber(r.day), r.kind);
  for (const r of projectRows) override.set(toDayNumber(r.day), r.kind);
  const covered = coveredYears ? new Set(coveredYears) : null;

  const isWorkdayN = (n) => {
    const o = override.get(n);
    if (o === 'holiday') return false;
    if (o === 'workday') return true;
    const wd = new Date(n * MS_PER_DAY).getUTCDay();
    return wd !== 0 && wd !== 6;
  };

  return {
    isWorkday: (iso) => isWorkdayN(toDayNumber(iso)),
    isWorkdayN,
    covers: (iso) => (covered ? covered.has(+iso.slice(0, 4)) : true),
  };
}

function stepToWorkday(cal, n, dir) {
  let k = 0;
  while (!cal.isWorkdayN(n)) {
    n += dir;
    if (++k > MAX_SCAN) throw new Error('找不到工作日（日曆資料異常？）');
  }
  return n;
}

/** 該日若不是工作日，往後找最近的工作日；本身是就回傳本身。 */
export function snapForward(iso, cal) {
  return fromDayNumber(stepToWorkday(cal, toDayNumber(iso), 1));
}

/** 該日若不是工作日，往前找最近的工作日；本身是就回傳本身。 */
export function snapBackward(iso, cal) {
  return fromDayNumber(stepToWorkday(cal, toDayNumber(iso), -1));
}

/** 從 iso 往後／往前數 n 個工作日（iso 本身不算）。n=0 等同 snapForward。 */
export function addWorkdays(iso, n, cal) {
  if (!Number.isInteger(n)) throw new Error('n 必須是整數');
  let d = toDayNumber(iso);
  if (n === 0) return fromDayNumber(stepToWorkday(cal, d, 1));
  const dir = n > 0 ? 1 : -1;
  let left = Math.abs(n), scanned = 0;
  while (left > 0) {
    d += dir;
    if (cal.isWorkdayN(d)) left--;
    if (++scanned > MAX_SCAN + Math.abs(n) * 8) throw new Error('addWorkdays 超出掃描上限');
  }
  return fromDayNumber(d);
}

/** [a, b] 閉區間內的工作日數；a > b 回傳 0。 */
export function workdaysBetween(a, b, cal) {
  const x = toDayNumber(a), y = toDayNumber(b);
  let c = 0;
  for (let d = x; d <= y; d++) if (cal.isWorkdayN(d)) c++;
  return c;
}

/**
 * 由起日與工作日長度算終點。起日若不是工作日會先順延到下一個工作日（回傳實際起日）。
 * duration 0 = 里程碑（起訖同一天，且為工作日）。
 */
export function endFromStart(startIso, durationWd, cal) {
  if (!Number.isInteger(durationWd) || durationWd < 0) throw new Error('duration_wd 必須是 ≥ 0 的整數');
  const start = snapForward(startIso, cal);
  const end = durationWd <= 1 ? start : addWorkdays(start, durationWd - 1, cal);
  return { start, end };
}

/** 由終點與工作日長度反推起日（倒推排程用）。終點若不是工作日會先往前對齊。 */
export function startFromEnd(endIso, durationWd, cal) {
  if (!Number.isInteger(durationWd) || durationWd < 0) throw new Error('duration_wd 必須是 ≥ 0 的整數');
  const end = snapBackward(endIso, cal);
  const start = durationWd <= 1 ? end : addWorkdays(end, -(durationWd - 1), cal);
  return { start, end };
}

/** 由起訖日算工作日長度（含兩端）；起訖都不在工作日上時，只算區間內的工作日。 */
export function durationFromRange(startIso, endIso, cal) {
  return workdaysBetween(startIso, endIso, cal);
}

/** FS + lag：後續任務最早可開始的日期。 */
export function fsEarliestStart(predEndIso, lagWd, cal) {
  return addWorkdays(predEndIso, 1 + (lagWd || 0), cal);
}
