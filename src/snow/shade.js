// 積雪與冰柱的逐像素打光。把一塊（tile）的雪寫進 RGBA 陣列，不碰 DOM。
// 光從左上方來；雪面當成往外鼓的厚度，用輪廓坡度＋雜訊起伏算法線，所以有受光面、背光面跟顆粒。
import { CELL } from "./pile.js";

export const LOW = 20, HIGH = 58, EDGE = 13;   // 最大高度（px）：底部平常／底部頁尾／頁首下緣
export const FLOOR_H = HIGH + 12, EDGE_H = 46; // 兩條雪各自的畫布高度
const PAL = {
  light: { lo: [138, 162, 204], mid: [222, 232, 246], hi: [255, 255, 255], cast: [52, 74, 120], castA: 0.3, ice: [120, 156, 205], iceA: 0.5 },
  dark: { lo: [62, 80, 118], mid: [158, 177, 211], hi: [246, 250, 255], cast: [0, 0, 0], castA: 0.55, ice: [150, 184, 226], iceA: 0.42 },
};
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const rnd = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const noise1 = (x, seed) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return rnd(i + seed) * (1 - u) + rnd(i + 1 + seed) * u; };

// 256×256 可無縫重複的起伏（存 x、y 方向的坡度）與顆粒
const N = 256;
let tex = null;
function texture() {
  if (tex) return tex;
  const h = new Float32Array(N * N), gx = new Float32Array(N * N), gy = new Float32Array(N * N), grain = new Float32Array(N * N);
  for (const [cells, amp] of [[7, 9], [17, 2.6]]) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = (x / N) * cells, fy = (y / N) * cells, i = Math.floor(fx), j = Math.floor(fy);
      const sm = (t) => t * t * (3 - 2 * t), u = sm(fx - i), v = sm(fy - j), r = (a, b) => rnd((a % cells) * 57 + (b % cells) * 131 + cells);
      h[y * N + x] += amp * ((r(i, j) * (1 - u) + r(i + 1, j) * u) * (1 - v) + (r(i, j + 1) * (1 - u) + r(i + 1, j + 1) * u) * v);
    }
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = y * N + x;
    gx[k] = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)];
    gy[k] = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
    grain[k] = rnd(k + 0.37) - 0.5;
  }
  tex = { gx, gy, grain };
  return tex;
}

/** 平滑取樣（格與格之間不會有折線感）。 */
function sample(h, x) {
  const f = x / CELL, i = Math.floor(f), t = f - i, at = (k) => h[k < 0 ? 0 : k >= h.length ? h.length - 1 : k];
  const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), s = (1 - t) ** 3 / 6, e = t ** 3 / 6;
  return a * s + b * (0.5 * t ** 3 - t * t + 2 / 3) + c * (-0.5 * t ** 3 + 0.5 * t * t + 0.5 * t + 1 / 6) + d * e;
}
/** 底部雪堆在 x 的高度（px）。 */
export const floorTop = (h, x, cap) => sample(h, x) * cap * (0.45 + 0.47 * noise1(x / 120, 3) + 0.08 * noise1(x / 38, 40));
const floorBack = (h, x, cap) => sample(h, x) * cap * (0.6 + 0.4 * noise1(x / 105, 90));
/** 頁首下緣的雪在 x 垂下多厚（px）：圓弧狀一坨一坨。 */
export const edgeDrop = (h, x) => {
  const f = x / 46 + 0.6 * noise1(x / 120, 7), lobe = Math.sqrt(Math.max(0, 1 - (2 * (f - Math.floor(f)) - 1) ** 2));
  return sample(h, x) * EDGE * (0.2 + 0.4 * lobe * (0.25 + 0.75 * rnd(Math.floor(f) + 11)) + 0.4 * noise1(x / 75, 21));
};
/** 冰柱：位置、粗細、長度固定由序號決定；有的地方成群、有的地方沒有。 */
export function iciclesBetween(h, x0, x1) {
  const out = [];
  for (let i = Math.floor(x0 / 17) - 1; i <= Math.ceil(x1 / 17) + 1; i++) {
    if (i < 0 || rnd(i + 500) > 0.15 + 0.6 * noise1(i / 5, 300)) continue;
    const x = i * 17 + rnd(i + 600) * 13, grow = clamp((sample(h, x) - 0.25) / 0.75);
    if (grow <= 0.02) continue;
    const size = rnd(i + 700) ** 2.2; // 多數短、少數長
    out.push({ x, r: 1.7 + size * 2.3, len: grow * (6 + size * 24), seed: i });
  }
  return out;
}

const put = (px, o, r, g, b, a) => { // 疊在既有像素上
  if (a <= 0) return;
  const b0 = px[o + 3] / 255, A = a + b0 * (1 - a);
  px[o] = (r * a + px[o] * b0 * (1 - a)) / A; px[o + 1] = (g * a + px[o + 1] * b0 * (1 - a)) / A; px[o + 2] = (b * a + px[o + 2] * b0 * (1 - a)) / A;
  px[o + 3] = A * 255;
};
function snow(px, o, P, x, y, s, nx, ny, dim, a) {
  const T = texture(), k = (((y / s) | 0) & 255) * N + (((x / s) | 0) & 255), f = (y & 255) * N + (x & 255); // 起伏用 CSS px、顆粒用實體像素
  nx -= T.gx[k] * 0.42; ny += T.gy[k] * 0.42;
  const nz = 0.75, q = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
  let l = (-0.5 * nx + 0.68 * ny + 0.54 * nz) * q * dim + T.grain[f] * 0.075;
  if (T.grain[(f * 7 + 13) & (N * N - 1)] > 0.497) l += 0.35; // 零星反光
  l = clamp(l);
  const [A, B, t] = l < 0.55 ? [P.lo, P.mid, l / 0.55] : [P.mid, P.hi, (l - 0.55) / 0.45];
  put(px, o, A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t, a);
}

/** 畫底部雪堆的一塊。x0：左緣（px）；s：每 px 幾個像素；w、H：像素尺寸。 */
export function paintFloor(px, { h, x0, s, w, cap, dark }) {
  const P = PAL[dark ? "dark" : "light"], H = Math.round(FLOOR_H * s);
  px.fill(0);
  for (let i = 0; i < w; i++) {
    const x = x0 + (i + 0.5) / s, a = floorTop(h, x, cap), b = Math.max(a, floorBack(h, x, cap));
    if (b < 0.4) continue;
    const sa = (floorTop(h, x + 2, cap) - floorTop(h, x - 2, cap)) / 4, sb = (floorBack(h, x + 2, cap) - floorBack(h, x - 2, cap)) / 4;
    const thin = clamp(b / 3), X = Math.floor(x0 * s) + i;
    for (let j = Math.max(0, Math.floor((FLOOR_H - b - 6) * s)); j < H; j++) {
      const up = FLOOR_H - (j + 0.5) / s, o = (j * w + i) * 4, db = b - up, da = a - up;
      if (db < 0) put(px, o, ...P.cast, P.castA * 0.45 * thin * (1 + db / 6) ** 2);
      if (db > -0.5 && da < 0.5) { const lip = Math.exp(-db / 4); snow(px, o, P, X, j + 90, s, -sb * 1.6 * lip, 0.15 + 0.8 * lip, 0.8 - 0.22 * Math.exp(da / 3), clamp((db + 0.5) * s) * thin); }
      if (da > -0.5) { const lip = Math.exp(-da / 5); snow(px, o, P, X, j, s, -sa * 1.8 * lip, 0.12 + 0.95 * lip, 1.02 - 0.2 * clamp(da / 40), clamp((da + 0.5) * s) * thin); }
    }
  }
}

/** 畫頁首下緣的一塊：先投影、再冰柱、最後蓋上雪。 */
export function paintEdge(px, { h, x0, s, w, dark }) {
  const P = PAL[dark ? "dark" : "light"], H = Math.round(EDGE_H * s), drop = new Float32Array(w);
  px.fill(0);
  for (let i = 0; i < w; i++) {
    const x = x0 + (i + 0.5) / s, d = (drop[i] = edgeDrop(h, x)), sh = edgeDrop(h, x - 2) + 2.5;
    if (d < 0.4) continue;
    for (let j = 0; j < Math.min(H, (sh + 7) * s); j++) { const e = (j + 0.5) / s - sh; put(px, (j * w + i) * 4, ...P.cast, P.castA * clamp(d / 3) * (e < 0 ? 1 : (1 - e / 7) ** 2)); }
  }
  for (const c of iciclesBetween(h, x0 - 8, x0 + w / s + 8)) {
    const top = edgeDrop(h, c.x) - 3, total = c.len + 3;
    for (let j = Math.max(0, Math.floor(top * s)); j < Math.min(H, (top + total + 1) * s); j++) {
      const t = ((j + 0.5) / s - top) / total;
      if (t < 0 || t >= 1) continue;
      const r = c.r * ((1 - t) ** 0.75) * (1 + 0.13 * Math.sin(t * total * 0.9 + c.seed)) + 0.35, cx = c.x + Math.sin(t * 2.4 + c.seed) * 0.5;
      for (let i = Math.max(0, Math.floor((cx - r - 3 - x0) * s)); i < Math.min(w, (cx + r + 4 - x0) * s); i++) {
        const dx = x0 + (i + 0.5) / s - cx, u = dx / r, o = (j * w + i) * 4, su = (dx - 1.8) / (r + 1.2);
        if (su * su < 1) put(px, o, ...P.cast, P.castA * 0.4 * (1 - su * su) * (1 - t));
        const cover = clamp((r - Math.abs(dx)) * s + 0.5);
        if (!cover) continue;
        const rim = Math.min(1, Math.abs(u)) ** 2.5, dk = 1 - 0.38 * rim * (u > 0 ? 1 : 0.55);
        put(px, o, P.ice[0] * dk, P.ice[1] * dk, P.ice[2] * dk, cover * (P.iceA * 0.55 + 0.42 * rim)); // 中間透、邊緣深
        put(px, o, 255, 255, 255, cover * (0.95 * Math.exp(-(((u + 0.38) / 0.2) ** 2)) + 0.4 * Math.exp(-(((u - 0.45) / 0.16) ** 2)) + 0.55 * clamp((t - 0.86) / 0.14) + 0.6 * clamp(1 - t * 5))); // 高光、反光、尖端水珠、接雪處變白
      }
    }
  }
  for (let i = 0; i < w; i++) {
    const d = drop[i];
    if (d < 0.4) continue;
    const slope = ((i < w - 1 ? drop[i + 1] : edgeDrop(h, x0 + (i + 1.5) / s)) - (i ? drop[i - 1] : edgeDrop(h, x0 + (i - 0.5) / s))) * 0.5 * s, X = Math.floor(x0 * s) + i;
    for (let j = 0; j < Math.min(H, (d + 1) * s); j++) {
      const y = (j + 0.5) / s, e = d - y, under = Math.exp(-e / 2.6); // 越靠下緣越朝下 → 背光
      snow(px, (j * w + i) * 4, P, X, j, s, slope * 1.5 * under, 0.75 - 1.75 * under, 1 - 0.28 * Math.exp(-y / 1.3), clamp((e + 0.5) * s) * clamp(d / 2.5));
    }
  }
}
