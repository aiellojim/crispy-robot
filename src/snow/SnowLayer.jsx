// 冬季下雪特效（2026-12-31）。12 月到 2 月，預設開，個人設定可關。
//   - 一張滑鼠會穿過去的 canvas，zIndex 9998：在頁首、通知、彈窗底下，不蓋住任何操作介面。
//   - 積雪兩處：頁首下緣（標了 data-snow-ledge 的元素，掛著小冰柱）與視窗底部。
//     底部平常只有 LOW 高，捲到頁尾（底下是空白）才長到 HIGH，不擋正在看的資料。
//   - 滑鼠經過積雪就清掉，噴一點雪粉；之後會再慢慢積回來。
//   - 切到其他分頁時停止；系統設定「減少動態效果」不顯示；手機只飄雪、不積雪。
import { useEffect, useRef } from "react";
import { CELL, deposit, sweep, resizePile, inSnowSeason } from "./pile.js";
import { useSnowPref } from "./usePref.js";

const LOW = 18, HIGH = 54, EDGE = 7;  // 積雪最大高度（px）：底部平常／底部頁尾／頁首下緣
const FILL_SEC = 150;                 // 大約多久積滿
const INK = {
  light: { flake: "128,148,184", soft: 0.6, top: "#FFFFFF", bottom: "#DCE5F2", line: "rgba(112,134,172,.5)", shade: "rgba(70,90,130,.12)" },
  dark: { flake: "236,242,252", soft: 0.85, top: "#E4EBF7", bottom: "#93A4C4", line: "rgba(255,255,255,.55)", shade: "rgba(0,0,0,.25)" },
};
const wave = (i, a, b) => 0.5 + 0.28 * Math.sin(i * a) + 0.22 * Math.sin(i * b + 1.7); // 雪面起伏，0–1

function Canvas({ isDark }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current, g = cv.getContext("2d");
    if (!g) return undefined;
    const small = window.matchMedia("(max-width: 760px), (pointer: coarse)");
    let W = 0, H = 0, flakes = [], puffs = [], floor = null, edge = null, cap = LOW, raf = 0, last = 0, slow = 0, edgeY = 0, room = LOW, dark = isDark(), mouse = null;

    const flake = (f, top) => {
      const z = Math.random(); // 遠近：近的大、快、清楚
      return Object.assign(f, { x: Math.random() * (W + 80) - 40, y: top ? -6 - Math.random() * 30 : Math.random() * H, z, r: 0.9 + z * 2.1, v: 26 + z * 46, p: Math.random() * 6.28, s: 0.5 + Math.random() * 0.9, a: 0.35 + z * 0.5 });
    };
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = document.documentElement.clientWidth; H = window.innerHeight;
      cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
      floor = resizePile(floor, W); edge = resizePile(edge, W);
      const n = Math.round(Math.min(110, small.matches ? 32 : W / 15));
      while (flakes.length < n) flakes.push(flake({}, false));
      flakes.length = n;
    };
    // 版面量測會觸發 reflow，不要每一格都做
    const measure = () => {
      // 取最低的一個：專案頁有頁首＋分頁列兩個，分頁列捲走後自動退回頁首下緣
      edgeY = Math.max(0, ...[...document.querySelectorAll("[data-snow-ledge]")].map((el) => el.getBoundingClientRect().bottom));
      const d = document.documentElement;
      room = d.scrollHeight - window.scrollY - H < 40 ? HIGH : LOW;
      dark = isDark();
    };
    const floorY = (i) => H - floor[i] * cap * (0.55 + 0.45 * wave(i, 0.045, 0.017));
    const edgeH = (i) => {
      const k = i % 27, spike = Math.max(0, 1 - Math.abs(k - 13) / 2.2) * (6 + 11 * wave(Math.floor(i / 27), 2.3, 5.1)); // 每隔一段一根冰柱
      return edge[i] * (EDGE * (0.45 + 0.55 * wave(i, 0.11, 0.037)) + spike * edge[i]);
    };
    const drawPile = (h, y, top, base) => {
      const ink = INK[dark ? "dark" : "light"];
      let i = 0;
      while (i < h.length) { // 清掉的地方斷開，一段一段畫
        while (i < h.length && h[i] < 0.02) i++;
        if (i >= h.length) break;
        const from = i;
        while (i < h.length && h[i] >= 0.02) i++;
        const face = new Path2D();
        face.moveTo((from - 1) * CELL, base);
        for (let k = from; k < i; k++) face.lineTo(k * CELL, y(k));
        face.lineTo(i * CELL, base);
        const fill = new Path2D(face); fill.closePath();
        const grad = g.createLinearGradient(0, top ? base : base - cap, 0, top ? base + 18 : base);
        grad.addColorStop(0, ink.top); grad.addColorStop(1, ink.bottom);
        g.save(); g.translate(0, top ? 2 : -2); g.strokeStyle = ink.shade; g.lineWidth = 3; g.stroke(face); g.restore(); // 影子用描邊畫，shadowBlur 太吃效能
        g.fillStyle = grad; g.fill(fill);
        g.strokeStyle = ink.line; g.lineWidth = 1; g.stroke(face);
      }
    };

    const frame = (t) => {
      raf = requestAnimationFrame(frame);
      if (t - last < 30) return; // 約 30fps 就夠：雪飄得慢，省一半運算
      const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
      if (t - slow > 250) { slow = t; measure(); }
      const piles = !small.matches;
      cap += (room - cap) * Math.min(1, dt * 2.5);
      const perSec = (flakes.length * 49) / Math.max(200, H), dose = floor.length / (FILL_SEC * perSec);
      g.clearRect(0, 0, W, H);
      const { flake: rgb, soft } = INK[dark ? "dark" : "light"]; // 淺底的雪花要淡，不然壓在字上像髒點
      for (const f of flakes) {
        const y0 = f.y;
        f.y += f.v * dt; f.p += f.s * dt; f.x += (Math.sin(f.p) * 14 + 5) * dt;
        if (piles && edgeY && y0 < edgeY && f.y >= edgeY) deposit(edge, f.x, dose);
        const i = Math.round(f.x / CELL), ground = piles && i >= 0 && i < floor.length ? floorY(i) : H + 6;
        if (f.y >= ground) { if (piles) deposit(floor, f.x, dose); flake(f, true); continue; }
        if (f.y < edgeY - 4) continue; // 在頁首後面，看不到
        g.fillStyle = `rgba(${rgb},${f.a * soft})`; g.beginPath(); g.arc(f.x, f.y, f.r, 0, 6.283); g.fill();
      }
      if (piles) { drawPile(floor, floorY, false, H + 1); if (edgeY) drawPile(edge, (i) => edgeY + edgeH(i), true, edgeY); }
      puffs = puffs.filter((p) => (p.life -= dt) > 0);
      for (const p of puffs) {
        p.vy += 260 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        g.fillStyle = `rgba(${rgb},${Math.min(0.9, p.life * 2)})`; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.fill();
      }
    };
    const start = () => { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const vis = () => (document.hidden ? stop() : start());
    const move = (e) => {
      if (small.matches || e.pointerType === "touch") return;
      const m = { x: e.clientX, y: e.clientY }, a = mouse || m; mouse = m;
      const lo = Math.min(a.y, m.y), hi = Math.max(a.y, m.y), i = Math.max(0, Math.min(floor.length - 1, Math.round(m.x / CELL)));
      const burst = (gone, y, up) => {
        for (let k = Math.min(14, Math.ceil(gone * 2)); k > 0 && puffs.length < 160 && gone > 0.05; k--)
          puffs.push({ x: m.x + (Math.random() - 0.5) * 34, y, vx: (Math.random() - 0.5) * 120 + Math.max(-160, Math.min(160, (m.x - a.x) * 5)), vy: up * (40 + Math.random() * 110), r: 0.8 + Math.random() * 1.8, life: 0.35 + Math.random() * 0.45 });
      };
      if (hi > floorY(i) - 10) burst(sweep(floor, a.x, m.x), H - 6, -1);
      if (edgeY && hi > edgeY - 3 && lo < edgeY + edgeH(i) + 6) burst(sweep(edge, a.x, m.x), edgeY + 5, 0.3);
    };
    const out = () => { mouse = null; };

    size(); measure(); start();
    window.addEventListener("resize", size); window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("pointermove", move, { passive: true }); document.addEventListener("pointerleave", out);
    document.addEventListener("visibilitychange", vis);
    return () => {
      stop(); window.removeEventListener("resize", size); window.removeEventListener("scroll", measure);
      window.removeEventListener("pointermove", move); document.removeEventListener("pointerleave", out); document.removeEventListener("visibilitychange", vis);
    };
  }, [isDark]);
  return <canvas ref={ref} data-snow aria-hidden="true" style={{ position: "fixed", inset: 0, width: "100%", height: "100%", zIndex: 9998, pointerEvents: "none" }}/>;
}

export default function SnowLayer({ isDark }) {
  const [on] = useSnowPref();
  if (!on || !inSnowSeason() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  return <Canvas isDark={isDark}/>;
}

/** 個人設定裡的開關；非冬季不顯示。立即生效，不用按儲存。 */
export function SnowSetting() {
  const [on, set] = useSnowPref();
  if (!inSnowSeason()) return null;
  return (
    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, cursor: "pointer", marginTop: 24, paddingTop: 18, borderTop: "1px solid var(--border)" }}>
      <span>
        <span style={{ display: "block", fontSize: 13, color: "var(--text)" }}>冬季下雪特效</span>
        <span style={{ display: "block", fontSize: 12, color: "var(--text-mid)", marginTop: 2 }}>只影響這台瀏覽器，切換後立即生效</span>
      </span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} style={{ width: 18, height: 18, accentColor: "var(--accent)", cursor: "pointer" }}/>
    </label>
  );
}
