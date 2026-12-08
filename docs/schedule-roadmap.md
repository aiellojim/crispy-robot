# 專案時程（Schedule）擴充路線圖

> 建立：2026-12-07。狀態：Phase 0 已完成（2026-12-07）；Phase 1a（唯讀時程分頁）、1b（編輯）已完成，待 Jim 以真實資料驗收；1c（拖曳）、匯出未做。本檔是規劃文件，不是架構決策；`docs/architecture.md` 要等 Phase 0 驗收後、經 Jim 同意再補。
> 真值來源優先序：程式碼 > 本檔。

## 目標

專案 kick-off 時，由我們排出一版清楚的時程表給客戶看：什麼時候要做什麼、哪些事要先完成、
目前哪件事沒完成會影響後面哪些項目。Phase 完成後，「新增任務」就是在編輯時程。

## 已定案的決策（Jim，2026-12-07）

1. **時程由 dashboard 持有**，和 Jira 沒有資料連動。Jira 看板和 RD 端分開，Due Date 由 Jim 手動判斷後填，
   所以不做 Jira 唯讀 bar、也不做寫回。
2. **要計算工作日**（排除週末與各地區假日），任務長度與相依順延都以工作日計。
3. **客戶需要看到**，初期用圖片或 PDF 輸出，不做入口網站。
4. **新時程分頁併入並取代「任務紀錄」**：新增任務 = 新增時程項目。

## 現況（2026-12-07 實查）

- `tasks` 表 25 筆（deadline 型 17、period 型 8），欄位：`name, description, type, deadline, period_start, period_end, url, completed, is_internal`。
  沒有層級、相依、負責人、進度。
- `tasks` 的使用者：`TasksTab`、`CalendarPage`、`App` 的 handlers（新增／刪除／upsert）、`send-push`（掃到期任務）。
  新模型必須保持這些讀寫不壞。
- `projects` 64 筆；地區：台灣 37、新加坡 11、日本 6、印尼 3、其他 3、馬來西亞 2、美國 1、澳洲 1。
- `hotel-project-dashboard.jsx` 約 6,185 行，純 inline style，無甘特／圖表套件。

## 資料模型

**擴充 `tasks`（全部 nullable 或有預設值，舊資料與舊讀寫不受影響）**

| 欄位 | 說明 |
|---|---|
| `parent_id` | 層級（階段 → 任務 → 子任務） |
| `kind` | `task`／`milestone`／`phase`；舊資料 deadline 型 → `milestone`、period 型 → `task` |
| `sort_order` | 同層排序 |
| `pic` | 負責人 |
| `progress` | 0–100 |
| `duration_wd` | 工作日天數 |
| `start_constraint` | 預設「依相依自動排」；可釘死日期 |

**日期仍存在既有欄位**：milestone 用 `deadline`，task 用 `period_start`／`period_end`。
工作日換算由前端與 RPC 算出後寫入這幾欄，所以行事曆、`send-push` 不用改。

**新表（建表 migration 一律同時寫 GRANT＋RLS，見 `docs/rls-baseline-2026-10-21.md`）**

- `task_dependencies(id, project_id, predecessor_id, successor_id, type, lag_wd)`；`type` 先只有 `FS`。
- `work_calendars`（地區假日）與 `project_non_working_days`（單一專案的自訂休息日，例如飯店封館期）。

**客戶可見**：沿用 `is_internal`（false = 客戶看得到）。匯出時一律先過濾 `is_internal = true` 的項目與備註。

## 工作日與假日

- 週末預設週六、週日；假日依專案 `region` 套對應地區的日曆。
- 美國、澳洲的國定假日依州而異，只有地區層級不夠，所以一定要有專案層級的自訂休息日。
- **假日資料來源待確認**：不從記憶填日期。Phase 0 先選定來源（公開假日資料集或官方公告）匯入，Jim 逐地區核對過才算完成；
  優先順序依專案數：台灣 → 新加坡 → 日本 → 其餘。
- 日期運算（加工作日、算工作日差）寫成純函式模組，附單元測試，前端與 RPC 共用同一份規則。

## Phase 0：地基（不做畫面）

- 打 tag `before-schedule-phase0`（符合「動 schema 要先打還原點」）。
- Migration：`tasks` 新欄位、`task_dependencies`、日曆表，附 GRANT＋RLS。
- 舊 25 筆資料回填 `kind`、`sort_order`；對照回填前後筆數與日期欄位完全一致。
- 新程式放 `src/schedule/`，不再長進巨檔：`dates`（工作日運算）、`tree`（層級展開／排序）、`graph`（相依圖）。
- 驗收：純函式測試通過；`npm run build` 通過；`CalendarPage`、`send-push` 讀同樣的 tasks 資料結果不變。

## Phase 1：時程分頁取代「任務紀錄」（可編輯，無相依）

- 專案頁新增「時程」分頁，取代「任務紀錄」。左側表格、右側時間軸（日／週／月縮放、今天線、逾期標紅）。
- 新增／編輯／刪除任務都在這裡：名稱、類型（任務／里程碑／階段）、起日、工作日天數、負責人、進度、客戶可見、連結、備註。
  原 `TasksTab` 的欄位（`description`、`url`、`completed`、`is_internal`）一個都不少。
- 拖曳移動、拖邊緣調整長度；層級縮排；排序。專案上線日與兩個批次期限自動顯示為里程碑。
- 長度與終點一律依工作日計；非工作日的格子在時間軸上淡化。
- 行事曆頁、推播照常運作（讀同樣欄位）。
- **匯出（基礎版）**：給客戶的 PDF／圖片，只含客戶可見項目；專用版面（A3 橫向），時間軸以 SVG 繪製，方便轉圖與列印。
- 驗收：build 通過且實際頁面確認；舊任務完整顯示；新增一筆任務後行事曆同步出現；匯出檔不含內部項目。

## Phase 2：相依性與影響分析（核心）

- FS（前置做完才能開始）＋ lag（工作日）；箭頭繪製；循環相依偵測（A→B→A 禁止建立）。
- 改前置任務的日期或長度時，後續任務依相依自動順延；**先預覽受影響的項目與新日期，確認後才寫入**（站內確認框）。
- 順延寫入用單一 RPC 在同一個 transaction 完成（一次改多列，不逐列更新）。
- **影響分析**：點選任務，高亮所有下游；任務逾期或未完成時，列出「因此被延後的下游項目」與延後工作日數。
- 違反相依（後續早於前置完成）時箭頭標紅。
- 匯出版面加上箭頭。
- 驗收：循環相依被擋；順延預覽與實際寫入結果一致；跨週末、跨假日的順延天數經 Jim 以實際日曆核對。

## Phase 3：標準範本

- 依產品（AVA／AVT／ACA／TMSP／GW／KMS／SiteChat／XViewer）一鍵產生標準階段、任務、工作日天數與相依。
- 範本內容由 Jim 提供（目前沒有現成的標準天數，不自行編造）；套用後可自由增刪改，客製工程項目直接加列。
- 可指定 kick-off 日或上線日，正推或倒推排程。

## Phase 4：跨專案與維運（視需求排序）

- 全專案總時程（依專案或 PIC 分泳道）；PIC 工作量視圖。
- 基準線 vs 目前，記錄延誤幾個工作日。
- 延誤、受阻時通知（先走站內通知；Chrome／Safari 推播問題未解，不依賴）。
- 把時程的日期整理成可複製的清單，方便 Jim 手動寫入 Jira Due Date（不做自動寫回）。
- 客戶入口網站的時程頁（目前明確不做）。

## 風險

- **巨檔**：新功能不放進 `hotel-project-dashboard.jsx`，只在原檔掛載分頁入口。
- **毛玻璃效能**：甘特的列與 bar 不套 `backdrop-filter`，只在外層容器套用。
- **併發**：順延會同時改多列，必須用 RPC＋transaction；一般單列編輯用既有的樂觀更新與還原。
- **假日資料正確性**：錯一天就會讓整串順延錯位，所以 Phase 0 要人工核對。
- **舊讀寫相容**：`CalendarPage`、`App` handlers、`send-push` 都直接讀寫 `tasks`，每個 Phase 驗收都要重驗。

## 已確認（Jim，2026-12-07）

1. 假日先做台灣、新加坡、日本；其餘地區用專案自訂休息日。
2. 假日資料可用公開資料匯入，再由 Jim 人工核對。
3. Phase 3 的標準範本（階段、天數、先後順序）由 Jim 提供。
4. 客戶版輸出目前沒有既有版型；設計時向 Jim 確認規格，原則是簡單易讀。

## Phase 0 完成紀錄（2026-12-07）

- 還原點：git tag `before-schedule-phase0`。
- Migration：`supabase/migrations/20261207_schedule_phase0.sql`（已套用到正式資料庫）。
  `tasks` 新增 `parent_id／kind／sort_order／pic／progress／duration_wd／start_constraint`；新表 `task_dependencies`、`work_calendars`、`project_non_working_days`（RLS 啟用、只開 `authenticated` 的「staff: full access」、`anon` 無任何權限）。
  `kind` 允許 NULL：舊程式（行事曆頁等）新增的列不會帶這欄，讀取時 NULL 依 `type` 推導（deadline → milestone，period → task）。
- 回填驗證：25 筆任務，原有 13 個欄位（含 `updated_at`）的逐列雜湊與套用前完全一致；17 筆 deadline → `milestone`、8 筆 period → `task`；`progress=100` 與 `completed` 一一對應；同專案內 `sort_order` 無重複。
- 假日資料：`supabase/migrations/20261207b_seed_work_calendars.sql`，台灣 33 筆（2026 年 16、2027 年 17）、新加坡 18 筆（10、8）、日本 33 筆（17、16），共 84 筆，只存週一至週五的休息日（週末本來就不上班）。
  來源：台灣為人事行政總處辦公日曆表（並與媒體彙整的連假資訊交叉核對）；新加坡為 MOM 公告與 Government Gazette；日本為國立天文台曆要項。
  `verified_at` 全部留空，等 Jim 逐筆核對後填入。台灣 2026、2027 官方日曆都沒有補班日；表結構仍保留 `kind='workday'`（補班日）供日後調整放假時使用。
- 工作日運算：`src/schedule/dates.js`（純函式）＋ `src/schedule/dates.test.js`（16 項測試，`npm test`）。
  涵蓋：加減工作日、起日＋長度算終點、終點倒推起日、FS＋lag、專案自訂休息日覆蓋地區日曆、補班日、日曆涵蓋年份檢查，以及台灣 2026／2027 春節、新加坡 Vesak 補假、日本黃金週與銀週的實例。
- **日曆需每年更新**：資料只涵蓋 2026–2027。`calendar.covers(date)` 對超出範圍的日期回傳 false，Phase 1 的畫面必須在排程跨到無資料年份時顯示警告，不可默默只排除週末。
- 尚未做：`tree`／`graph` 模組（Phase 1／2 需要時再加）、RPC。

## Phase 1a 完成紀錄（2026-12-07）

- 專案頁新增「時程」分頁（目前排在最後；與「任務紀錄」並存，1b 驗收後才取代任務紀錄並移到該位置）。唯讀。
- 表格＋時間軸：日／週／月縮放、今天線、逾期標紅、已完成標綠、層級縮排、階段由子項彙總、非工作日與假日淡化、未排程項目只列在表格。
- 專案上線日與兩個批次期限只**顯示**為「專案日期」里程碑，不寫進 `tasks`（Jim 確認：批次期限是舊架構，新專案不一定有）。
- 工作日數（工日欄）依專案地區的 `work_calendars` 與該專案的 `project_non_working_days` 計算；地區沒有假日資料、或排程跨到無資料的年份時，頁面頂端顯示警告。
- App 載入 `tasks` 時補讀新欄位（`kind`、`parent_id`、`sort_order`、`pic`、`progress`、`duration_wd`、`start_constraint`）；任務紀錄的寫入欄位不變。
- 新程式：`src/schedule/` 的 `SchedulePage.jsx`、`tree.js`、`layout.js`（連同 `dates.js` 共 33 項測試）；主檔只加了分頁入口、一個 icon 與載入欄位。
- 驗收方式：用假資料（含春節連假、跨年、沒有假日資料的地區、空專案）在淺色／深色截圖確認。**尚未用真實資料看過**，請 Jim 打開一個有任務的專案確認。

## Phase 1b 完成紀錄（2026-12-08）

- 時程分頁可新增／編輯／刪除／同層上下移。點表格的列或時間軸上的 bar 開編輯視窗；右上「＋ 新增項目」。專案資訊的日期（上線日、批次期限）維持唯讀。
- 預設值（Jim 確認）：新增項目類型＝任務、客戶可見＝關（`is_internal = true`）。起日預設為今天起第一個工作日、長度 1 個工作日。
- 欄位：類型（任務／里程碑／階段）、名稱、上層項目、起日／工作日數／終點、負責人、進度（100 = 已完成）、客戶可見、連結、備註；`TasksTab` 原有欄位一個不少。
- 日期互動：起日與終點一定落在工作日（落在週末或假日會自動順延／往前並提示）；改起日或工作日數會重算終點，改終點會重算工作日數；里程碑只有一個日期，不自動順延、只提示。階段日期可留空，由子項目彙總。
- 寫入：日期仍放在舊欄位（里程碑 `deadline`、任務／階段 `period_start`／`period_end`），所以行事曆、推播不用改。儲存成功才更新畫面；失敗會在視窗內顯示錯誤。刪除上層項目時，子項目的 `parent_id` 由資料庫設為 NULL（變成最上層）。
- 「完成」以 `completed` 為準（任務紀錄也用它）：未完成時進度最多顯示 99%，進度拉到 100 等於標為已完成。
- 驗證：46 項測試；假資料環境互動測試（新增、改日期、週末起日順延、編輯、上移、刪除、階段與子項目）；並在正式資料庫以 `authenticated` 身分模擬同樣的新增／更新／刪除，確認 RLS 與限制都通過（交易已回滾，沒有留下資料）。
- 還沒做：拖曳（1c）、客戶版匯出、移除「任務紀錄」分頁（等 Jim 驗收 1b 後把「時程」移到原位取代）。
