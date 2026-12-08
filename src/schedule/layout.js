// 時間軸的幾何計算（純函式）：顯示範圍、縮放、表頭刻度。
import { toDayNumber, fromDayNumber } from './dates.js';

export const ZOOMS = {
  day: { label: '日', px: 36 },
  week: { label: '週', px: 14 },
  month: { label: '月', px: 5 },
};

const dow = (n) => new Date(n * 86400000).getUTCDay(); // 0 = 週日

/** 今天的本地日期（YYYY-MM-DD）。 */
export function localTodayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 顯示範圍：涵蓋所有日期與今天，前後各留空，起點對齊週一、終點對齊週日，至少 4 週。
 * 沒有任何日期時，顯示今天前一週到後七週。
 */
export function computeRange(dates, todayIso) {
  const t = toDayNumber(todayIso);
  const ns = dates.filter(Boolean).map(toDayNumber);
  let lo, hi;
  if (ns.length === 0) {
    lo = t - 7; hi = t + 49;
  } else {
    lo = Math.min(t, ...ns) - 7;
    hi = Math.max(t, ...ns) + 28;
  }
  lo -= (dow(lo) + 6) % 7; // 往前到週一
  hi += (7 - dow(hi)) % 7; // 往後到週日
  if (hi - lo + 1 < 28) hi = lo + 27;
  return { startN: lo, endN: hi, days: hi - lo + 1 };
}

export const dayIndex = (range, iso) => toDayNumber(iso) - range.startN;

/** 表頭上層：每個月佔的格數。 */
export function monthSegments(range) {
  const segs = [];
  for (let i = 0; i < range.days; i++) {
    const iso = fromDayNumber(range.startN + i);
    const key = iso.slice(0, 7);
    const last = segs[segs.length - 1];
    if (last && last.key === key) last.len++;
    else segs.push({ key, label: `${iso.slice(0, 4)} / ${iso.slice(5, 7)}`, from: i, len: 1 });
  }
  return segs;
}

/** 表頭下層（週與月縮放）：每週一個刻度，標籤是該週週一的日期。 */
export function weekTicks(range) {
  const ticks = [];
  for (let i = 0; i < range.days; i += 7) {
    const iso = fromDayNumber(range.startN + i);
    ticks.push({ idx: i, iso, label: `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`, short: String(+iso.slice(8, 10)) });
  }
  return ticks;
}

/** 範圍內出現、但日曆沒有涵蓋的年份（用來顯示「這一年沒有假日資料」警告）。 */
export function uncoveredYears(range, cal) {
  const years = new Set();
  const y0 = +fromDayNumber(range.startN).slice(0, 4);
  const y1 = +fromDayNumber(range.endN).slice(0, 4);
  for (let y = y0; y <= y1; y++) years.add(y);
  return [...years].filter((y) => !cal.covers(`${y}-06-15`));
}
