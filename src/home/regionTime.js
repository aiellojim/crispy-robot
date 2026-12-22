// 各地區的當地時間（跨國開會、催資料時判斷對方是不是上班時間）。
// 橫跨多個時區的國家用一個代表城市，畫面上會寫出城市名，不讓人誤以為整個國家同一個時間。
const TZ = {
  台灣: ["Asia/Taipei"], 日本: ["Asia/Tokyo"], 新加坡: ["Asia/Singapore"], 印尼: ["Asia/Jakarta", "雅加達"], 馬來西亞: ["Asia/Kuala_Lumpur"],
  澳洲: ["Australia/Sydney", "雪梨"], 美國: ["America/New_York", "紐約"], 泰國: ["Asia/Bangkok"], 越南: ["Asia/Ho_Chi_Minh"], 菲律賓: ["Asia/Manila"],
  香港: ["Asia/Hong_Kong"], 澳門: ["Asia/Macau"], 中國: ["Asia/Shanghai"], 韓國: ["Asia/Seoul"], 英國: ["Europe/London"], 加拿大: ["America/Toronto", "多倫多"],
};
export function regionTime(region, now = new Date()) {
  const z = TZ[region];
  if (!z) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: z[0], hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(now).map((p) => [p.type, p.value]));
  const h = +parts.hour;
  return { text: `${parts.hour}:${parts.minute}`, city: z[1] || "", working: !["Sat", "Sun"].includes(parts.weekday) && h >= 9 && h < 18 };
}
/** 太陽直射點（緯度、經度），誤差約 1 度，用來決定地球的日夜面。 */
export function subsolar(now = new Date()) {
  const start = Date.UTC(now.getUTCFullYear(), 0, 0);
  const day = (now.getTime() - start) / 86400000;
  const lat = -23.44 * Math.cos((2 * Math.PI * (day + 10)) / 365.25);
  const b = (2 * Math.PI * (day - 81)) / 364;
  const eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const mins = now.getUTCHours() * 60 + now.getUTCMinutes();
  const lon = -((mins + eot) / 4 - 180);
  return { lat, lon: ((lon + 540) % 360) - 180 };
}
