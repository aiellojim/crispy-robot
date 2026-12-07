// 主題色彩 token（淺色／深色）——全站配色的「唯一來源」。
//
// 為什麼獨立成檔：同一組 token 要在兩個位置各定義一次——
//   淺色：`:root`（預設）＋ `html[data-theme="light"]`（手動切到淺色時，要壓過作業系統的深色 media query）
//   深色：`@media (prefers-color-scheme: dark) :root`（「系統」模式）＋ `html[data-theme="dark"]`（手動深色）
// 以前是手抄四份、靠人記得同步（`--glass-surface` 漏放過一次，見 docs/architecture.md）；現在只改這裡。
// jim 彩蛋的 `html.jim-mode-effect` 是第三套（只出現一次，仍在 hotel-project-dashboard.jsx 的 GLOBAL_CSS）。
//
// 新增 token 的規則：
//   - 一般色彩 token → 加在下面 LIGHT_TOKENS／DARK_TOKENS（兩邊都要有）＋ jim 區塊
//   - 玻璃質感加成用的 `--lg-*` token → 在 src/glassFx.js（它有自己的五個區塊）
// 這個檔案只有字串常數，沒有任何執行期副作用，之後換前端框架可以原封不動搬走。

export const LIGHT_TOKENS = `
    --bg: #F5F5F5;
    --surface: #FFFFFF;
    --surface-raised: #FAFAFA;
    --border: #E5E5E5;
    --border-mid: #D4D4D4;
    --text: #111111;
    --text-mid: #5F5F5F;
    --text-subtle: #656565;
    --accent: #E8621A;
    --accent-text: #E8621A;
    --on-accent: #FFFFFF;
    --on-solid: #FFFFFF;
    --accent-light: #FFF4EE;
    --accent-border: rgba(232,98,26,0.25);
    --accent-subtle: rgba(232,98,26,0.07);
    --green: #15803D;
    --green-light: #F0FDF4;
    --green-subtle: rgba(22,163,74,0.08);
    --amber: #B45309;
    --amber-light: #FFFBEB;
    --amber-subtle: rgba(180,83,9,0.08);
    --red: #CE2C31;
    --red-light: #FEF2F2;
    --red-subtle: rgba(220,38,38,0.07);
    --purple: #7C3AED;
    --purple-light: #F5F3FF;
    --purple-subtle: rgba(124,58,237,0.07);
    --shadow-sm: 0 1px 2px rgba(0,0,0,0.05);
    --shadow: 0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04);
    --cal-launch-bg: #DBEAFE; --cal-launch-text: #1E40AF; --cal-launch-border: #93C5FD;
    --cal-batch1-bg: #DCFCE7; --cal-batch1-text: #166534; --cal-batch1-border: #86EFAC;
    --cal-batch2-bg: #F3E8FF; --cal-batch2-text: #6B21A8; --cal-batch2-border: #D8B4FE;
    --cal-task-bg:   #FEF3C7; --cal-task-text:   #92400E; --cal-task-border:   #FCD34D;
    --cal-period-bg: #FFE4E6; --cal-period-text:  #9F1239; --cal-period-border: #FCA5A5;
    --cal-jira-bg: #F5F5F4; --cal-jira-text: #57534E; --cal-jira-border: #D6D3D1;
    --prod-ava:#1e6fb5; --prod-avt:#0e7490; --prod-aca:#0e7a5a;
    --prod-tmsp:#7c3aed; --prod-gw:#b45309; --prod-kms:#be185d; --prod-sitechat:#4338ca; --prod-xviewer:#4d7c0f;
    --row-hover: rgba(232,98,26,0.14); /* 列表列 hover／focus：淺色用透明品牌橘（灰底在白玻璃上看不出來）；深色沿用 surface-raised */
    --glass-surface: rgba(255,255,255,0.90);
    --glass-surface-hover: rgba(255,255,255,0.95);
    /* 2026-12-07：全站背景改為 Acid Graphics × Y2K 色帶底圖（public/canvas/，淺色／深色各一張，
       由 scripts/gen_canvas.py 產生）。底圖取代原本的三層色暈，所以 glow 三色清成透明；
       jim mode（jsx 的 html.jim-mode-effect）仍用 glow 駭客綠，並把 --canvas-art 設成 none。 */
    --canvas-veil: rgba(255,255,255,0.22);
    --text-canvas: #1F1F1F; /* 直接放在底圖上的小字（頁面副標、分組標籤）；卡片裡的字照常用 --text-mid */
    --canvas-art: url(/canvas/canvas-light.webp);
    --canvas-grain: url(/canvas/canvas-grain.png);
    --canvas-glow-1: transparent;
    --canvas-glow-2: transparent;
    --canvas-glow-3: transparent;
  `;

export const DARK_TOKENS = `
    --bg: #17171E;
    --surface: #21212B;
    --surface-raised: #2A2A36;
    --border: #32323F;
    --border-mid: #42424F;
    --text: #EDEDED;
    --text-mid: #B8B8C2;
    --text-subtle: #A4A4B0;
    --accent: #E8621A;
    --accent-text: #E8621A;
    --on-accent: #FFFFFF;
    --on-solid: #1A0F05;
    --accent-light: #2A1A0A;
    --accent-border: rgba(232,98,26,0.3);
    --accent-subtle: rgba(232,98,26,0.08);
    --green: #22C55E;
    --green-light: #052E16;
    --green-subtle: rgba(34,197,94,0.1);
    --amber: #F59E0B;
    --amber-light: #1C1200;
    --amber-subtle: rgba(245,158,11,0.1);
    --red: #F26B6B;
    --red-light: #2D0F0F;
    --red-subtle: rgba(239,68,68,0.1);
    --purple: #A78BFA;
    --purple-light: #1E0A3C;
    --purple-subtle: rgba(167,139,250,0.1);
    --shadow-sm: 0 1px 2px rgba(0,0,0,0.4);
    --shadow: 0 1px 3px rgba(0,0,0,0.5), 0 1px 2px rgba(0,0,0,0.4);
    --cal-launch-bg: #1A2744; --cal-launch-text: #93C5FD; --cal-launch-border: #1E3A6E;
    --cal-batch1-bg: #0A2E1A; --cal-batch1-text: #86EFAC; --cal-batch1-border: #14532D;
    --cal-batch2-bg: #1E0A3C; --cal-batch2-text: #D8B4FE; --cal-batch2-border: #4C1D95;
    --cal-task-bg:   #2A1C00; --cal-task-text:   #FCD34D; --cal-task-border:   #78350F;
    --cal-period-bg: #2D0A14; --cal-period-text:  #FCA5A5; --cal-period-border: #881337;
    --cal-jira-bg: #292524; --cal-jira-text: #D6D3D1; --cal-jira-border: #78716C;
    --prod-ava:#4d90d4; --prod-avt:#22c4de; --prod-aca:#22a474;
    --prod-tmsp:#a78bfa; --prod-gw:#f59e0b; --prod-kms:#e879a0; --prod-sitechat:#818cf8; --prod-xviewer:#8cc63f;
    --row-hover: #2A2A36;
    --glass-surface: rgba(33,33,43,0.74);
    --glass-surface-hover: rgba(42,42,54,0.84);
    --canvas-veil: rgba(10,10,16,0.30);
    --text-canvas: #C8C8D2;
    --canvas-art: url(/canvas/canvas-dark.webp);
    --canvas-grain: url(/canvas/canvas-grain.png);
    --canvas-glow-1: transparent;
    --canvas-glow-2: transparent;
    --canvas-glow-3: transparent;
    `;

// ─── 字級／圓角收斂（UI 3，2026-10-30）──────────────────────────────────────────
// 元件全是 inline style 的數字，沒有 CSS 變數可引用，所以這裡只是「新程式碼要用的刻度表」，
// 既有的數字已經照這個刻度整批收斂過（字級 15 種→9 種、圓角 12 種→6 種）。
// 規則：說明文字／資料文字最小 12；11 只留給「全大寫＋字距」的欄位標籤（label／section caption）。
// 圓角 20 專給膠囊型按鈕（pill），圓形用 "50%"。
export const FONT_SCALE = { label: 11, small: 12, body: 13, base: 14, lead: 16, title: 20, h2: 24, h1: 32, hero: 44 };
export const RADIUS_SCALE = { xs: 4, sm: 6, md: 8, lg: 12, xl: 16, pill: 20 };
