// 積雪的計算（純函式）。一排高度值，每格 CELL px；數值 0–1 = 該處「最大積雪高度」的比例，
// 畫的時候才乘上實際高度，所以同一份雪可以隨捲動變厚變薄。
export const CELL = 4;
const MAX_SLOPE = 0.09; // 相鄰兩格的高度差上限，超過就往低的那邊滑

/** 12/1 到隔年 2 月底。 */
export const inSnowSeason = (d = new Date()) => [11, 0, 1].includes(d.getMonth());

/** 視窗寬度改變時沿用原本的積雪，不要整片消失。 */
export function resizePile(h, width) {
  const n = Math.max(1, Math.ceil(width / CELL) + 1), out = new Float32Array(n);
  if (h?.length) for (let i = 0; i < n; i++) out[i] = h[Math.min(h.length - 1, Math.round((i / Math.max(1, n - 1)) * (h.length - 1)))];
  return out;
}

/** 在 x 落下 amount（以「格」為單位的總量），散在附近幾格，太陡就往兩邊滑。 */
export function deposit(h, x, amount) {
  const c = Math.round(x / CELL), R = 4;
  let w = 0;
  for (let k = -R; k <= R; k++) w += 1 - Math.abs(k) / (R + 1);
  for (let k = -R; k <= R; k++) { const i = c + k; if (i >= 0 && i < h.length) h[i] = Math.min(1, h[i] + (amount * (1 - Math.abs(k) / (R + 1))) / w); }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = Math.max(1, c - 14); i < Math.min(h.length, c + 15); i++) {
      const d = h[i] - h[i - 1];
      if (Math.abs(d) > MAX_SLOPE) { const m = (Math.abs(d) - MAX_SLOPE) * 0.5 * Math.sign(d); h[i] -= m; h[i - 1] += m; }
    }
  }
}

/** 鼠標從 x0 掃到 x1：半徑內的雪清掉，邊緣留斜坡。回傳清掉的總量（用來決定噴多少雪粉）。 */
export function sweep(h, x0, x1, radius = 26) {
  const a = Math.min(x0, x1), b = Math.max(x0, x1);
  let gone = 0;
  for (let i = Math.max(0, Math.floor((a - radius) / CELL)); i <= Math.min(h.length - 1, Math.ceil((b + radius) / CELL)); i++) {
    const x = i * CELL, d = x < a ? a - x : x > b ? x - b : 0, keep = Math.min(1, (d / radius) ** 2);
    const next = h[i] * keep;
    gone += h[i] - next; h[i] = next;
  }
  return gone;
}
