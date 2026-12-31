// 冬季下雪特效（2026-12-31）。12 月到 2 月，預設開，個人設定可關。
//   - 一張滑鼠會穿過去的 canvas，zIndex 9998：在頁首、通知、彈窗底下，不蓋住任何操作介面。
//   - 積雪兩處：頁首下緣（標了 data-snow-ledge 的元素，掛著冰柱）與視窗底部。
//     底部平常只有 LOW 高，捲到頁尾（底下是空白）才長到 HIGH，不擋正在看的資料。
//   - 滑鼠經過積雪就清掉，噴一點雪粉；之後會再慢慢積回來。
//   - 切到其他分頁時停止；系統設定「減少動態效果」不顯示；手機只飄雪、不積雪。
import { useEffect, useRef } from "react";
import { LOW, HIGH, FLOOR_H, EDGE_H, floorTop, edgeDrop, paintFloor, paintEdge } from "./shade.js";
import { CELL, deposit, sweep, resizePile, inSnowSeason } from "./pile.js";
import { useSnowPref } from "./usePref.js";

const FILL_SEC = 150;                 // 大約多久積滿
const TILE = 64;                       // 雪是一塊一塊重畫的：積得很慢，每格動畫只更新幾塊，被掃到的立刻更新
const FLAKE = { light: ["128,148,184", 0.75], dark: ["240,245,255", 1] }; // 淺底的雪花要淡，不然壓在字上像髒點
const sprite = (rgb) => { // 邊緣柔和的雪花
  const c = document.createElement("canvas"); c.width = c.height = 32;
  const g = c.getContext("2d"), d = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  d.addColorStop(0, `rgba(${rgb},1)`); d.addColorStop(0.35, `rgba(${rgb},.75)`); d.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = d; g.fillRect(0, 0, 32, 32);
  return c;
};

function Canvas({ isDark }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current, g = cv.getContext("2d");
    if (!g) return undefined;
    const small = window.matchMedia("(max-width: 760px), (pointer: coarse)");
    let W = 0, H = 0, flakes = [], puffs = [], floor = null, edge = null, cap = LOW, raf = 0, last = 0, slow = 0, edgeY = 0, room = LOW, dark = isDark(), mouse = null, S = 1, bands = [];
    const dots = { light: sprite(FLAKE.light[0]), dark: sprite(FLAKE.dark[0]) };

    const flake = (f, top) => {
      const z = Math.random(); // 遠近：近的大、快、清楚
      return Object.assign(f, { x: Math.random() * (W + 80) - 40, y: top ? -6 - Math.random() * 30 : Math.random() * H, z, r: 0.9 + z * 2.1, v: 26 + z * 46, p: Math.random() * 6.28, s: 0.5 + Math.random() * 0.9, a: 0.35 + z * 0.5 });
    };
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = document.documentElement.clientWidth; H = window.innerHeight;
      cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
      floor = resizePile(floor, W); edge = resizePile(edge, W);
      S = dpr;
      const tw = Math.round(TILE * S), n0 = Math.ceil((W * S) / tw);
      bands = [[floor, FLOOR_H, paintFloor], [edge, EDGE_H, paintEdge]].map(([h, height, paint]) => {
        const c = document.createElement("canvas"); c.width = n0 * tw; c.height = Math.round(height * S);
        const x = c.getContext("2d");
        return { h, paint, c, x, img: x.createImageData(tw, c.height), tw, caps: new Float32Array(n0), dirty: new Set(Array(n0).keys()), next: 0 };
      });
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
      const was = dark; dark = isDark();
      if (was !== dark) bands.forEach((b) => b.caps.forEach((_, i) => b.dirty.add(i)));
    };
    const redraw = (b, i) => {
      b.paint(b.img.data, { h: b.h, x0: (i * b.tw) / S, s: S, w: b.tw, cap, dark });
      b.x.putImageData(b.img, i * b.tw, 0); b.caps[i] = cap; b.dirty.delete(i);
    };
    const refresh = (b) => {
      let n = 0;
      for (const i of b.dirty) { redraw(b, i); if (++n >= 10) return; }
      for (; n < 2; n++) { redraw(b, b.next); b.next = (b.next + 1) % b.caps.length; }
    };
    const touch = (b, x0, x1) => { for (let i = Math.max(0, Math.floor(((Math.min(x0, x1) - 34) * S) / b.tw)); i <= Math.min(b.caps.length - 1, Math.floor(((Math.max(x0, x1) + 34) * S) / b.tw)); i++) b.dirty.add(i); };

    const frame = (t) => {
      raf = requestAnimationFrame(frame);
      if (t - last < 30) return; // 約 30fps 就夠：雪飄得慢，省一半運算
      const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
      if (t - slow > 250) { slow = t; measure(); }
      const piles = !small.matches;
      cap += (room - cap) * Math.min(1, dt * 2.5);
      const perSec = (flakes.length * 49) / Math.max(200, H), dose = floor.length / (FILL_SEC * perSec);
      g.clearRect(0, 0, W, H);
      const soft = FLAKE[dark ? "dark" : "light"][1], dot = dots[dark ? "dark" : "light"];
      for (const f of flakes) {
        const y0 = f.y;
        f.y += f.v * dt; f.p += f.s * dt; f.x += (Math.sin(f.p) * 14 + 5) * dt;
        if (piles && edgeY && y0 < edgeY && f.y >= edgeY) deposit(edge, f.x, dose);
        const i = Math.round(f.x / CELL), ground = piles && i >= 0 && i < floor.length ? H - floor[i] * cap * 0.7 : H + 6;
        if (f.y >= ground) { if (piles) deposit(floor, f.x, dose); flake(f, true); continue; }
        if (f.y < edgeY - 4) continue; // 在頁首後面，看不到
        g.globalAlpha = f.a * soft; g.drawImage(dot, f.x - f.r * 1.6, f.y - f.r * 1.6, f.r * 3.2, f.r * 3.2);
      }
      g.globalAlpha = 1;
      if (piles) {
        const [fl, ed] = bands, tw = fl.tw / S;
        refresh(fl); refresh(ed);
        for (let i = 0; i < fl.caps.length; i++) { const k = cap / (fl.caps[i] || cap), hh = FLOOR_H * k; g.drawImage(fl.c, i * fl.tw, 0, fl.tw, fl.c.height, i * tw, H - hh, tw, hh); } // 高度正在變時先拉伸，之後才重畫
        if (edgeY) g.drawImage(ed.c, 0, edgeY, ed.c.width / S, EDGE_H);
      }
      puffs = puffs.filter((p) => (p.life -= dt) > 0);
      for (const p of puffs) {
        p.vy += 260 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        g.globalAlpha = Math.min(0.95, p.life * 2.2); g.drawImage(dot, p.x - p.r * 1.7, p.y - p.r * 1.7, p.r * 3.4, p.r * 3.4);
      }
      g.globalAlpha = 1;
    };
    const start = () => { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const vis = () => (document.hidden ? stop() : start());
    const move = (e) => {
      if (small.matches || e.pointerType === "touch") return;
      const m = { x: e.clientX, y: e.clientY }, a = mouse || m; mouse = m;
      const lo = Math.min(a.y, m.y), hi = Math.max(a.y, m.y);
      const burst = (gone, y, up) => {
        for (let k = Math.min(14, Math.ceil(gone * 2)); k > 0 && puffs.length < 160 && gone > 0.05; k--)
          puffs.push({ x: m.x + (Math.random() - 0.5) * 34, y, vx: (Math.random() - 0.5) * 120 + Math.max(-160, Math.min(160, (m.x - a.x) * 5)), vy: up * (40 + Math.random() * 110), r: 0.8 + Math.random() * 1.8, life: 0.35 + Math.random() * 0.45 });
      };
      if (hi > H - floorTop(floor, m.x, cap) - 10) { touch(bands[0], a.x, m.x); burst(sweep(floor, a.x, m.x), H - 6, -1); }
      if (edgeY && hi > edgeY - 3 && lo < edgeY + edgeDrop(edge, m.x) + 10) { touch(bands[1], a.x, m.x); burst(sweep(edge, a.x, m.x), edgeY + 5, 0.3); }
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
