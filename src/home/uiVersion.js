// 新舊版切換（2026-12-17 Jim：不分週慢慢換，直接給一個新／舊版切換）。
// 存在 localStorage（每台瀏覽器各自記），預設新版；html[data-ui] 讓 CSS 換背景（品牌橘細線的 3D 等高線地形，由 dev/terrain-render.js 產生）。
// 之後要拿掉舊版：刪掉這個檔、HomePage 舊版與 header 的切換鈕即可，詳見 docs/jsx-map.md。
import { useState, useEffect, useCallback } from "react";

export const UI_KEY = "hotel-dash-ui";
const read = () => {
  try { return localStorage.getItem(UI_KEY) === "old" ? "old" : "new"; } catch { return "new"; }
};

const CSS = `
  html[data-ui="new"]:not([data-theme="dark"]) { --canvas-art: url(/canvas/terrain-light.webp); }
  html[data-ui="new"][data-theme="dark"] { --canvas-art: url(/canvas/terrain-dark.webp); }
  @media (prefers-color-scheme: dark) {
    html[data-ui="new"]:not([data-theme="light"]) { --canvas-art: url(/canvas/terrain-dark.webp); }
  }
  html[data-ui="new"][data-canvas="contour"]:not([data-theme="dark"]) { --canvas-art: url(/canvas/contour-light.svg); }
  html[data-ui="new"][data-canvas="contour"][data-theme="dark"] { --canvas-art: url(/canvas/contour-dark.svg); }
  html[data-ui="new"].jim-mode-effect { --canvas-art: none; }
`;

function ensureCss() {
  if (typeof document === "undefined" || document.getElementById("ui-version-css")) return;
  const el = document.createElement("style");
  el.id = "ui-version-css";
  el.textContent = CSS;
  document.head.appendChild(el);
}

export function useUiVersion() {
  const [ui, setUi] = useState(read);
  useEffect(() => {
    ensureCss();
    document.documentElement.dataset.ui = ui;
    try { localStorage.setItem(UI_KEY, ui); } catch { /* 無痕模式等存不進去就算了 */ }
  }, [ui]);
  const toggle = useCallback(() => setUi((v) => (v === "new" ? "old" : "new")), []);
  return [ui, setUi, toggle];
}
