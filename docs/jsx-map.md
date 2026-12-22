# jsx 章節地圖 — `src/hotel-project-dashboard.jsx`

> 產出基準：commit `1046d95`（2026-07-03，由 scanner subagent 實掃；當日全檔 3,979 行）。
> **行號會隨改動漂移，一律以「名稱」欄的字串 grep 定位，行號僅供判斷位置量級。**
> 2026-08-27 補充：全檔已成長到 ~5,117 行（多次表單連結/KMS/eb-console 相關新增），下方多數行號
> 已是量級參考而非精確值；下次有空建議整檔重掃一次更新此表。
> 2026-12-08 補充：全檔約 5,869 行。**`TasksTab` 與 `newTask` 已移除**（「時程」分頁取代「任務紀錄」，還原點 tag `before-replace-tasks-tab`）；
> 專案頁 step 4 改渲染 `<SchedulePage .../>`（程式在 `src/schedule/`，不在本檔）。下表多數行號已嚴重漂移，仍以 grep 名稱為準。
> 用法：查表 → `grep -n "<名稱>" src/hotel-project-dashboard.jsx` → 只讀該區段（Read 加 offset/limit）。**禁止整檔讀取。**
> 本檔可由模型自行更新：大幅改動 jsx 後，重掃並更新對應列與檔頭 commit hash。

## Imports / Export

- Imports：`react`（useState/useMemo/useEffect/useCallback/useRef/Fragment）、`react-dom`（createPortal）、`@supabase/supabase-js`（createClient）、`./OrganicLoader.jsx`（loading 動畫，見「其他檔案」）、`./schedule/SchedulePage.jsx`（時程分頁）、`./ime.js`（`useIme`）、`./theme.js`、`./glassFx.js`（玻璃質感加成，見「其他檔案」）。無其他外部套件。
- 環境變數：`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_GEMINI_API_KEY`。
- Export：僅 `export default function App`（位於約第 3634 行）。

## 區塊地圖（依檔案內出現順序）

| 名稱（grep 用） | 約略行號 | 說明 |
|---|---|---|
| `const sb = createClient` | 5–8 | Supabase client 單例 |
| `PRODUCTS` / `INTEGRATIONS` / `COUNTRIES` / `PRODUCT_COLORS` | 11–17 | 產品、串接、國家清單與產品顏色 |
| `BASIC_ITEMS` / `FAQ_ITEMS` / `FAQ_LABEL` / `ACA_ITEM` / `BATCH2_ITEMS` / `GW_ITEM` | 19–27 | 各階段 checklist 項目定義與 link key；`FAQ_LABEL`＝畫面上顯示的「KMS 及後端設定」（DB key 仍是 faq） |
| `CAL_COLORS` | 30–37 | 行事曆事件顏色 |
| `const C = {` | 39–58 | 全域顏色 / 樣式 token（2026-08-05 已完成 C.blue→C.accent 改名） |
| `baseInput` | 59–64 | 共用 input 基礎樣式 |
| `const GLOBAL_CSS` | 65–199 | 全域 CSS 字串（主題變數來自 `theme.js`；末段含 `.hv-*` hover class；模組載入時單次注入 `<head>`，id=`app-global-css`） |
| `daysUntil` `fmtDate` `getFlags` `calcTotal` `calcPct` `dbToUi` `uiToDb` `newProject` | 201–297 | 純工具函式群：日期、進度計算、DB↔UI 轉換 |
| `LinearProgress` / `ProgressCard` | 300–326 | 進度條與進度卡片 |
| `Icon` / `ICONS` / `AielloLogo` / `Ico` | 327–380 | SVG icon 元件與 path 定義、Logo |
| `MiniBar` / `Card` / `SectionLabel` / `SectionCount` | 381–411 | 版面小元件 |
| `renderRichText` / `RichText` | 412–457 | 富文字（連結/換行）解析渲染 |
| `FInput` `Chip` `CheckRow` `NoteArea` `SheetLink` `Batch2Card` `NavRow` | 458–535 | 表單元件群 |
| `OvCheckRow` `OvCard` `OvBatch2Row` | 536–588 | 專案總覽頁唯讀元件 |
| `FilterSelect` / `THEME_OPTIONS` / `ThemeToggle` | 589–633 | 篩選下拉與主題切換 |
| `VAPID_PUBLIC_KEY` `urlBase64ToUint8Array` `subToKeys` `getOrCreateSub` `updateSub` `deleteSub` | 634–673 | **Web Push 區**：訂閱管理（讀寫 `push_subscriptions`） |
| `NOTIFY_OPTIONS` / `NotificationPanel` | 675–853 | 通知設定面板（訂閱專案、提前天數、取消訂閱） |
| `InAppNotifModal` | 854–949 | 站內即時通知彈窗（緊急 / 客戶通知） |
| `CalendarPage` | 950–1311 | 行事曆頁（2026-12-09 起唯讀：只顯示；點任務事件跳專案「時程」分頁，不再新增／編輯／刪除任務） |
| `ProjectCard` | `grep -n "^const ProjectCard"` | 首頁專案卡片（2026-12-17 從 `HomePage` 抽出，舊版首頁與新版「卡片」檢視共用） |
| `HomePage` | 1312–1622 | 舊版首頁：專案列表、地區/PIC 篩選、統計（新舊版切換到「舊版」時才用） |
| `homeKit` / `HomeV2` / `UiVersionToggle` | `grep -n "homeKit\|HomeV2\|UiVersionToggle"`（`AI Chat` 區塊前） | 新版首頁的接線：把巨檔裡的共用元件打包給 `src/home/HomePageV2.jsx`；header 的新版／舊版切換 |
| `GEMINI_API_KEY` / `renderMarkdown` / `AiPanel` | 1623–1908 | **Gemini AI 區**：AI 助理面板（fetch Gemini API） |
| `CustomerAccessPanel` | 1909–2072 | 客戶後台帳號管理（呼叫 `customer-access-manage`） |
| `SiteChatEbConsolePanel` | ~2615–2870（`CustomerAccessPanel` 之後、`JiraTab` 之前） | 2026-08-27 新增，2026-09-01 改成工作佇列架構（詳見 `docs/todo.md` #11）：內部限定的 SiteChat→eb-console 推送面板（預覽 `sitechat_settings` 的三語 bot_name/greeting/theme + 人工審核）。「確認推送」`handlePush()` 現在只是對 `sitechat_ebconsole_pushes` 做一筆 `insert(status:'pending')`（**不再呼叫** `EBCONSOLE_PROXY`/`ebconsole-proxy`，那支 Edge Function 目前保留部署但沒有呼叫者），真正打 eb-admin.aiello.ai 的工作由 `scripts/ebconsole-push-agent.mjs`（Jim 本機跑的常駐輪詢腳本，因為 eb-admin 的防火牆只讓內網連、Edge Function 沒有固定出口 IP 連不到）認領處理；面板在有 pending/processing 任務時每 3 秒自動輪詢刷新紀錄。觸發按鈕是 `ProjectDetail` 裡緊接在「飯店填寫表單連結」卡片後面、`info.products.includes("SiteChat")` 才顯示的新 Card；狀態 `showEbConsolePush` 宣告處緊鄰既有的 `showCustomerAccess`。 |
| `JIRA_PROXY` `CUSTOMER_ACCESS_MANAGE` `JIRA_ANON` `JIRA_STATUSES` `statusStyle` `jiraFetch` `parseEpicId` | 2073–2115 | **Jira 設定/函式區**：endpoint、狀態樣式、共用請求 |
| `JiraTab` | 2116–2329 | Jira 分頁；內含 `fetchIssues`(≈2127)、`handleUpdateDescription`(≈2136)、`openDropdown`(≈2157)、`doTransition`(≈2166) |
| ~~`TasksTab`~~ | — | 已於 2026-12-08 移除。時程分頁入口：`grep -n "<SchedulePage"`（`ProjectDetail` 的 step 4，傳入 `db`／`projectId`／`info`／`tasks`／`onTasksChange`／`confirm`／`useEsc`）；實作見下方「其他檔案」的 `src/schedule/` |
| `ProjectDetail` | 2553–3461 | **專案詳情主元件（最大）**：各階段表單、寫 `project_progress`、Jira epic 綁定、push 訂閱同步 |
| `LoginPage` | 3462–3539 | 登入頁 |
| `UserSettingsPanel` | 3540–3633 | 使用者設定（upsert `user_profiles`） |
| `export default function App` | 3634–3979 | 根元件，見下 |

## `App` 根元件內部（3634–3979）

| 區塊 | 約略行號 | 說明 |
|---|---|---|
| State 宣告 | 3635–3651 | page/view/projects/allTasks/activeId/theme/session/profile 等 |
| Auth effect + `loadProfile` | 3655–3684 | 監聽 auth session、載入 `user_profiles` |
| 主資料載入 effect | 3686–3709 | 讀 `projects` / `project_progress` / `tasks` 組裝 |
| `handleNew` / `handleUpdate` / `handleDelete` / `handleOpen` | 3710–3756 | 專案 CRUD handlers |
| `urgentNotifs` / `fetchCustomerNotifs` / 輪詢 effect | 3757–3795 | 通知邏輯（讀 `notifications` 表） |
| 渲染分支 | 3796–3979 | authLoading → LoginPage → loading → 主畫面 |

## 其他檔案

- `src/App.jsx`（122 行）：Vite 官方樣板 counter，**與本專案無關**，勿誤讀。
- `src/main.jsx`（8 行）：進入點。
- `src/ime.js`（2026-12-08 新增）：`useIme()`，輸入法組字中的 Enter 判斷（Chrome／Safari 行為不同）。用法與適用位置見 `docs/architecture.md`「鍵盤／無障礙／確認框」；`grep -n "useIme\|isComposingKey" src/hotel-project-dashboard.jsx` 可列出巨檔內的使用處。
- `src/schedule/`（2026-12-07 起）：專案時程分頁，一律在這裡改，不要長回巨檔。`dates.js`（工作日運算）、`tree.js`（層級展開／階段彙總）、`template.js`（標準範本引擎，3a）、`templateApply.js`／`TemplateDialog.jsx`／`templates/`（套用範本，3b）、`layout.js`（時間軸座標）、`taskModel.js`（表單模型與拖曳規劃）、`TaskEditor.jsx`（新增／編輯視窗）、`SchedulePage.jsx`（分頁本體）、`exportSvg.js`／`exportFile.js`／`ExportDialog.jsx`（客戶版匯出）；各檔旁有 `*.test.js`。架構與規則見 `docs/architecture.md`「專案時程」，規劃與完成紀錄見 `docs/schedule-roadmap.md`。
- `src/schedule/baseline.js`／`BaselineDialog.jsx`（2026-12-11）：基準線（套用範本自動存、附理由手動重存），寫 `schedule_baselines`。
- `src/health/fromProject.js`（2026-12-11）：App 專案 → 健康度與紅黃綠樣式；規則本身在 `supabase/functions/_shared/health.js`（前端與 `send-digest` 共用）。checklist 項目常數在 `supabase/functions/_shared/checklist.js`，巨檔從那裡 import。
- `src/overview/`（2026-12-11）：「跨專案里程碑」分頁，`milestones.js`（純函式）＋`OverviewPage.jsx`。
- `src/home/`（2026-12-17，首頁改版，先上 preview）：新版首頁一律在這裡改，不要長回巨檔。`homeData.js`（KPI、需要處理、接下來 4 週、地區彙總、表格排序；純函式；「比上週」12-17 Jim 決定拿掉）＋`homeData.test.js`、`HomePageV2.jsx`（版面）、`ProjectGlobe.jsx`（three.js 地球，自己一張「地區分布」卡，React.lazy 載入；換主題只換顏色不重建；標籤重疊時紅燈／專案多的優先；手機寬度、減少動態效果、沒有 WebGL 時不載入，只顯示地區清單）、`landDots.js`／`countryCoords.js`（地球點陣與地區座標）、`uiVersion.js`（新舊版切換，localStorage `hotel-dash-ui`，預設新版；`html[data-ui="new"]` 時背景換成 `public/canvas/contour-*.svg`）。
  - 背景等高線由 `scripts/gen_contour.py`（numpy）產生，調密度改 `LEVEL_STEP`，留白改 `KEEP`／遮罩參數，跑完重新 commit 兩張 SVG。
  - 假資料檢查頁：`dev/home-preview.html`，只在 Vercel preview build（`VERCEL_ENV=preview`）打包，見 `vite.config.js`；production 不會有。
  - 還原點：git tag `before-home-redesign-2026-12-17`。
- `src/OrganicLoader.jsx`（2026-10-06 新增）：全站 loading 動畫的**唯一替換點**。jsx 內共 11 處 `<OrganicLoader .../>`（`grep -n "<OrganicLoader" src/hotel-project-dashboard.jsx`），取代原本的 `animation:"spin ..."` 轉圈。
- `src/theme.js`（2026-10-06 新增）：淺／深色主題的 CSS 變數 token 本體（`LIGHT_TOKENS`／`DARK_TOKENS` 兩個字串）。`GLOBAL_CSS` 用 `${LIGHT_TOKENS}`／`${DARK_TOKENS}` 在四個位置（`:root`、dark media、`html[data-theme=light]`、`html[data-theme=dark]`）各引用一次，**改主題色只動這個檔案一處**。
- `src/glassFx.js`（2026-10-06 新增）：Liquid Glass 的質感加成層，模組載入時把 CSS 注入 `<head>`（id=`glass-fx-css`）並掛一個全站 `pointermove` listener。匯出 `GLASS_BG`／`GLASS_BG_HOVER`（斜向光背景）、`RIM`／`RIM_HOVER`（邊緣高光）、`tint(a)`（色調陰影）、`glassTint(name)`（玻璃底＋同色系淡色，完成/啟用態用）、`PANEL_SHADOW`（側邊面板陰影）、`MODAL_SHADOW`（彈窗陰影）、`CTA_CLASS`（主色 CTA 按鈕，`grep -n CTA_CLASS` 可列出全部套用處）；`className="lg-live"` 啟用游標邊緣光。jsx 內引用處：`grep -n "GLASS_BG\|RIM\|tint(\|lg-live" src/hotel-project-dashboard.jsx`。材質參數（透明度/blur）仍在 `GLASS` 常數與 GLOBAL_CSS 的 `--glass-surface`，不在這個檔案。細節見 `docs/todo.md`「Glass v2」。
  - 改外觀只動此檔：`DEFAULT_VARIANT`（orbit / ripple）、`SPEED`、`ORBIT` / `RIPPLE` 設定物件、`VARIANTS` 註冊表、`LOADER_CSS`（keyframes，模組載入時自動注入 `<head>`，不動 `GLOBAL_CSS`、不新增 CSS 變數）。
  - 呼叫端 props：`size`（高度；按鈕 13、區塊 24~28、全頁 56）、`color`（預設 `var(--accent)`）、`variant`（`orbit` / `ripple` / `cradle`）、`label`、`style`。
  - 唯一不用預設款的地方：AI 打字泡泡（`grep -n 'variant="cradle"'`）用 `cradle`（牛頓擺，size 20，寬約 3.7 倍高）。
  - `GLOBAL_CSS` 內舊的 `@keyframes spin` 已無使用者，暫留未刪。
  - 預覽頁：`dev/loader-preview.html`（僅開發用，不進 build），改 loader 後先在這頁看效果。
  - 還原點：git tag `before-organic-loader-2026-10-06`。
- `customer-portal/Dashboard.jsx`：**不存在於本 repo**（2026-07-03 查證），位置未確認。

## 首頁改版第三版（2026-12-22，branch `claude/home-redesign-v3`，先上 preview）
- `src/home/HomePageV3.jsx`（版面）、`homeV3Css.js`（樣式）、`GlobeStage.jsx`（地球）、`regionTime.js`（各地區當地時間、太陽位置）；資料整理仍在 `homeData.js`（新增 `regionDetail`、`launchLanes`）。App 的「新版」改用 `HomeV3`；`HomeV2`／`HomePageV2.jsx`／`ProjectGlobe.jsx` 只剩 `dev/home-preview` 對照用，定案後可刪。
- 顏色規則：橘色只給品牌與可操作的東西；紅黃綠只給健康度；其他一律中性色。
- 地球：一節柱子＝一個專案，顏色＝該專案健康度；日夜面依現在時間；只在轉動／換主題／改資料時重畫。
- 背景：`public/canvas/terrain-{light,dark}.webp`，由 `dev/terrain-render.html` 算 3D 地形輸出，執行時不佔 GPU。
- 卡片的分段進度來自巨檔 `sectionStats()`，分母規則必須跟 `calcTotal` 一致。
- `src/useSaveQueue.js`（2026-12-22）：自動存檔佇列。右上角「已儲存／未儲存」是資料庫的真實結果；失敗保留內容並自動重試。**checklist 與專案欄位一律經過它寫入，不要另外直接呼叫 `update_check_item`。**
- `src/route.js`（2026-12-22）：網址 `?project=<id>&tab=<0-5>`／`?page=calendar|overview` ↔ 畫面，讓上一頁、重新整理、貼連結都可用。
- 頁首的 `.ah-*` class（`GLOBAL_CSS`）：列表頁與專案頁共用的窄螢幕規則。
