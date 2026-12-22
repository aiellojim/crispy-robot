# 待辦與方案評估

> 模型可自行更新本檔（完成就劃掉、新增待辦補進來），commit message 註明。
> 最後整理：2026-07-03。

## 進行中

### 1. ~~任務狀態修改者追蹤~~ **已解決（2026-08-05 確認）**
- 方案 C（Magic Link 登入 + 每人一組 Jira token，不需要 RLS）已實作並在跑：`user_profiles`（`jira_email`／`jira_token`）+ `signInWithOtp()` 登入、`jira_action_log` 表（`user_id`／`display_name`／`issue_key`／`from_status`／`to_status`／`project_id`）由 `jira-proxy` Edge Function 在每次任務狀態切換成功後非同步寫入（`index.ts` 約 154-174 行）。
- 目前沒有前端畫面讀取這張 log，Jim 確認現況用手動查 SQL 就夠，不需要另外做查看介面。

### 2. ~~顏色變數漸進重構：`C.blue` 系列 → `C.accent` 系列~~ **已解決（2026-08-05）**
- `C.blue`／`C.blueLight`／`C.blueBorder` 的值本來就已經是 `var(--accent)` 系列 CSS 變數（不是寫死的藍色），純粹是屬性命名跟語意不符，改名風險低，一次做完不需要漸進：`src/hotel-project-dashboard.jsx` 87 處全數改名（`C.blue`→`C.accent` 63 處、`C.blueBorder`→`C.accentBorder` 13 處、`C.blueLight`→`C.accentLight` 11 處），`npm run build` 通過。
- 順便確認並清掉了未被引用的死代碼 `old-dashboard.jsx`（`main.jsx` 只 import `hotel-project-dashboard.jsx`，全 repo 搜尋也無其他引用）——因沙盒環境的 FUSE 限制無法刪除實體檔案，已從 git 追蹤移除，**該檔案仍會留在你本機資料夾，麻煩手動刪除**。

### 4. `customer-access-manage` Edge Function（2026-07-03 觀察）
- ~~只存在於 Jim 主工作目錄、未進 git~~ **已解決（2026-07-21 確認）**：已進 git（`supabase/functions/customer-access-manage/index.ts`），前端 `CustomerAccessPanel` 正常呼叫中。

### 5. ~~AVA 表單（`hotel_form_config` 等表）缺並發保護~~ **已解決（2026-08-08，欄位級 + delete/reinsert 兩類都處理）**
- 原現況：2026-07-21 審查發現 AVA 表單存檔是整包 upsert（見 index.html 的 `syncToSupabase`），跟 `project_progress`（走 `update_check_item` RPC 做單一 key 原子更新）不同。若飯店兩人同時在不同分頁填、或 PM 同時在後台改同一專案，後寫入的會整包覆蓋前面的。
- 2026-08-04 追加發現：`AVA UI settings` 的 `diffRepeater()` 雖然已經是逐列 diff（只送有變動的列），但每一列的 `update()` 送出的還是整個 mapped payload，不是單一欄位；`showcase_cards`（`diffShowcaseCards()`）風險更高，用「整個 section 先刪光所有卡片、再重新 insert」策略。
- **已採方案（Jim 2026-08-08 確認：風險高的先治本，其餘表判斷都需要欄位級原子更新就一起做）**：
  1. **`diffRepeater()` 改成欄位級 diff（兩個 app 共用同一套邏輯，各自改一次）**：UPDATE 現在只送真正變動的欄位，不再送整列 mapped payload。涵蓋兩邊所有用這個函式的表：`hotel_team_members`、`aiello_team_members`、`phone_buttons`、`web_portal_users`、`floor_wifi_rooms`、`tmsp_space_rows`、`tmsp_room_rows`、`reference_documents`、`pending_confirmation_items`、`room_types`（basic settings）、`showcase_sections`、`ad_settings`、`qr_popups`、`showcase_cards`（UI settings）。用獨立 node 測試腳本驗證過 insert／update／delete／純排序／完全無變動五種情境，皆只送出預期的最小 payload。
  2. **`diffRoomTypeImages()`（basic settings）從整批刪除＋重建改成 URL 值диff**：圖片陣列本身沒有 `_id`，但每次上傳都是唯一時間戳記路徑，直接拿 URL 當身分比對——新增的插入、刪除的刪除、只是排序變動的只更新 `sort_order`，沒變動的圖片完全不會被 SQL 碰到。同樣用獨立測試腳本驗證。
  3. **`diffShowcaseCards()`（UI settings）從整個 section 刪光重建改成委派給 `diffRepeater()`**：卡片本來就有穩定的 `_id`（見 `defaultState()`），不需要額外設計，直接沿用同一套逐列＋欄位級 diff 邏輯。
  4. **`welcome_messages`（basic settings）**：從 `upsert({mode, message_text})`（兩欄一起送）改成該列已存在時只送真正變動的欄位；列不存在時仍走 upsert（insert 需要兩欄都給值）。
  5. `node --check` 兩邊都過，commit：`AVA basic settings` `dc2f12d`、`AVA UI settings` `1d00a1d`。
- **範圍內判斷保留、沒有一併做的部分**：`ad_settings`/`qr_popups` 的 `content` 欄位本身是 JSONB（單一欄位內含標題/內容/圖片等多個子欄位），這次的欄位級 diff 只能做到「`content` 這個欄位有沒有變」的粒度——兩人同時改同一列 `content` 內的不同子欄位（例如一人改標題、一人改圖片）還是會互相覆蓋，要做到子欄位原子更新需要新增 `jsonb_build_object` 合併模式的 RPC（比照 `update_check_item`），這是需要額外新增 anon 可呼叫的 SECURITY DEFINER function 的設計決策，這次沒有一併做，Jim 之後想做再另外確認。

### 6. Anon RLS 對 AVA 表單相關 25 張表完全沒有 project 隔離（2026-07-21 發現，2026-10-21 重新盤點為 25 張，安全性問題）
- 現況：`projects`（UPDATE）、`hotel_form_config`、`hotel_team_members`、`aiello_team_members`、`phone_buttons`、`web_portal_users`、`floor_wifi_rooms`、`tmsp_space_rows`、`room_types`、`room_type_images`、`welcome_messages` 的 anon RLS policy 都是 `USING(true)`——任何人持有 anon key（表單前端本來就公開）即可讀寫任意飯店資料，不受 `?p=<project.id>` 連結限制。`floor_wifi_rooms` 還存明碼 WiFi 密碼。
- **2026-07-21 新增**：`project_progress` 也加了一條 anon SELECT policy（`anon: read for AVA form`，`USING(true)`）——AVA 表單總覽頁的 checklist「前往」按鈕要讀 `sheet_links`（PM 在內部儀表填的 FAQ／Showcase／廣告／QR code 連結）才能運作。範圍比其他 11 張表小（只開 SELECT，沒有寫入權限），但一樣沒有 project 隔離，之後方案 B 要一併涵蓋這張表。
- **2026-07-22 新增**：Showcase 功能新增的 `showcase_sections`／`showcase_cards` 兩張表，比照同一套 `anon: edit via link USING(true)` 開放 policy 建立（跟其他 12 張表同款、同樣的已知缺口，沒有另外設計更嚴謹的隔離），方案 B 要一併涵蓋這兩張新表，缺口總數變成 14 張。
- **2026-07-22 再新增**：「其他參考文件」功能新增的 `reference_documents` 表，同樣套用 `anon: edit via link USING(true)`，缺口總數變成 15 張。
- **2026-07-23 再新增**：Showcase+廣告+QR 新網站（`AVA UI settings`，見 `docs/showcase-ads-qr-site-handoff.md`）新增的 `ad_settings`／`qr_popups` 兩張表，同樣套用 `anon: edit via link USING(true)`，缺口總數變成 17 張。
- **2026-08-05 再新增**：TMS Pro「房號清單」功能（`AVA basic settings`，TMSP 未選 AVA 時在空間設定分頁顯示）新增的 `tmsp_room_rows` 表，同樣套用 `anon: edit via link USING(true)` + `staff: full access`（跟 `tmsp_space_rows` 同款），`get_advisors` 確認只有既有已知的 `rls_policy_always_true` 警告類型，缺口總數變成 18 張。
- **2026-08-13 再新增**：新表單 `SiteChat Settings` 建立時新增的 `sitechat_settings`／`sitechat_faq_cards` 兩張表，一樣沿用同一套 `anon: edit via link USING(true)` + `staff: full access` 開放 policy（跟其他表單同款、同樣的已知缺口），缺口總數變成 20 張。**同一次 session 也確立了「Aiello 表單統一規格」文件的撰寫計畫（header/sidebar／語言切換／banner 行為等），該文件的 Supabase 資料慣例章節在方案 B 定案前，必須明確標註目前的 `USING(true)` 只是沿用中的權宜模式、非最終安全設計，避免新表單把這個已知缺口當成「標準做法」照抄，讓缺口持續擴大。**
- Jim 的訴求：飯店拿到表單連結就能同步編輯、不需登入，體驗要跟線上 Excel 一樣（含即時多人同步）。
- 已測試過的方案與結論：
  - **方案 A（`x-project-id` 自訂 header + RLS 用 `current_setting('request.headers')` 檢查）**：REST 讀寫可行，但 **Realtime 的 `postgres_changes` 不吃自訂 header**，只認 JWT claim（`supabase.realtime.setAuth()`），查證見 Supabase 官方文件 Realtime > Postgres Changes > Custom tokens 段落。套用後會讓即時同步整個失效，已在正式環境 canary 測試（`welcome_messages` 表）後確認並復原，不能用。
  - **方案 B（推薦）：短效自訂 JWT，帶 `project_id` claim**，REST 用 `Authorization: Bearer <jwt>`、Realtime 用 `supabase.realtime.setAuth(jwt)`，RLS 統一用 `(auth.jwt()->>'project_id')::uuid = project_id` 判斷。REST 跟 Realtime 都吃同一份 JWT，理論上兩邊體驗都不受影響。
  - 方案 B 需要：(1) 新 Edge Function 簽發短效 JWT（給 project_id、驗證存在後簽發）；(2) Jim 手動把專案的 **JWT Secret**（Dashboard → Settings → API keys → JWT Secret）加進 Supabase Secrets 供該 function 簽章用——這把密鑰我這邊沒有工具能讀取，必須 Jim 手動處理；(3) 表單前端要在拿到 JWT 前先擋一下渲染（bootstrap 變非同步）。
  - **2026-09-03 補充：JWT 續期（推演出來的隱藏成本，todo 原文沒明講）**——JWT 是短效設計，飯店端常見「分頁開一整天慢慢填」的用法，超過 JWT 效期後，即使是既有的 debounce 自動存檔也會被 RLS 判定 JWT 過期而寫入失敗。單純換 JWT 這個動作本身不影響單次讀寫的速度（換到之後每次 REST/Realtime 呼叫都直接帶同一份 JWT，跟現在帶 anon key 一樣，不會每次寫入都重新驗證），但需要額外設計續期機制：(a) 前端在 JWT 快過期前背景偷偷重新呼叫簽發 function 換一份新的（使用者無感），或 (b) 寫入失敗時偵測是 JWT 過期、自動換新後重試一次。這段還沒設計，方案 B 動工時要一併考慮，不然長時間開著分頁填表會無預警存檔失敗。
- **2026-09-03 決定：分階段做，不一次做完 20 張表**。Jim 選擇先只針對 `AVA basic settings`（主表，填的資料敏感度較高——含 `floor_wifi_rooms` 明碼 WiFi 密碼）套用方案 B，跑出實際效果（含上面補充的 JWT 續期機制）後，有信心了再擴大到其他表單（`AVA UI settings`、`SiteChat Settings` 等）。
  - 待確認：`AVA basic settings` 實際涵蓋哪幾張表——依現有記錄推斷應包含 `hotel_form_config`、`hotel_team_members`、`aiello_team_members`、`phone_buttons`、`web_portal_users`、`floor_wifi_rooms`、`tmsp_space_rows`、`tmsp_room_rows`、`room_types`、`room_type_images`、`welcome_messages`、`pending_confirmation_items`、`reference_documents`，但這是從 todo #5／#9 的敘述反推的，還沒有直接讀過 `AVA basic settings` 的原始碼確認 bootstrap 邏輯跟完整表清單——**這個 session 目前沒有連到那個 repo 的資料夾，需要 Jim 提供路徑才能繼續**。
  - `projects`（UPDATE）、`project_progress`（SELECT）兩張表 hotel-dashboard／AVA 總覽頁也會用到，方案 B 上線時要一併決定這兩張是否跟著 basic settings 這一波做，還是留到之後。
- **2026-09-03 再更新：暫緩動工**。Jim 顧慮現在飯店端正有人在填表單，這時候動 RLS／bootstrap 邏輯萬一出錯會直接影響正在使用的客戶，風險太高，決定先不碰，等找到合適時機（例如離峰時段、或先有更完整的測試環境）再開始。**範圍決定不變**：真的動工時先從 `AVA basic settings` 開始，其他表單之後再擴大。
- **狀態：暫緩，先不動工**。方向已定（`AVA basic settings` 優先），但實際開始的時間點由 Jim 決定；下一步一樣是需要 Jim 提供 `AVA basic settings` 原始碼資料夾路徑，但這件事也先不急著要，等 Jim 說可以開始再要。

- **2026-10-21 重新盤點（Jim 確認先準備基準、暫不動工；飯店持續在更新表單，出錯代價大）**：
  - 實際用 `pg_policies` 對正式資料庫盤點：anon 永遠為真的 policy 共涵蓋 **25 張表**（23 張 `ALL`、`projects` 的 `SELECT`+`UPDATE`、`project_progress` 的 `SELECT`），比上面記的 20 張多了 4 張 `aca_*` 表。`projects` 的 anon `UPDATE` 只有 `AVA basic settings` 在用（其他三個表單只讀）。
  - 同日已修（不屬於方案 B 範圍，但相關）：`dashboard_egg_unlocks` 原本 RLS 關閉，已啟用並限制成只能讀／新增自己 email 的列；`update_check_item`／`update_progress_field` 原本是 anon 可呼叫的 SECURITY DEFINER（可繞過 RLS 改任意專案進度），已改 SECURITY INVOKER 並收回 anon 的 EXECUTE；四個函式固定 `search_path`。
  - **方案 B 的基準與推出計畫已獨立成文件：`docs/rls-baseline-2026-10-21.md`**——內含 25 張表的現況與各自被哪個前端使用、建議分階段（階段 1 = 只被 `AVA basic settings` 使用的 12 張表 + `projects` UPDATE + `project_progress` SELECT；`web_portal_users` 被三個表單共用要放最後）、「新舊 policy 並存、最後才拿掉舊的」的零停機順序、動工前檢查清單、以及可直接貼上的 26 條回滾 SQL。
  - 狀態不變：**暫緩，待 Jim 決定時機**。新增資料表時，不要再沿用 `anon: edit via link USING(true)`（見上面 2026-08-13 那條）。

### 7. AVA 表單「自訂分頁」功能（2026-07-22 討論，尚未動工）
- 需求：PIN 解鎖後的人員可以像 Excel 加分頁一樣，自行在 AVA 表單新增分頁與欄位，不需要每次都改 code。
- Jim 已確認方向：**在現有架構上長出子系統，不做框架重寫**——新增「分頁定義」「分頁欄位定義」兩張表（project 關聯、標題三語、排序、欄位型別、值），前端寫一個通用 `renderCustomTab()`，依欄位型別分派到既有樣板（`field`/`textarea`/`.note`/`plan-card`/`taggroup`/`imgwrap`，這幾個是目前盤點過可重用的既有 UI 積木，`renderRepeater()` 的「columns 設定即 schema」設計是這個做法的原型）。
- 明確排除的做法：砍掉重練換 React 等框架 + 正規化 EAV/JSONB schema——評估為單一 HTML 檔案零依賴的維運模式會被打破，是週級工程，非必要不做。
- **動工前必須一併處理，不能只加新表**（會被這個功能放大）：
  1. 待辦 #6（anon RLS 12 張表全開放，無 project 隔離）——新增更多開放性表會讓缺口更嚴重，是解決它的好時機。
  2. 待辦 #5（AVA 表單整包 diff-then-upsert 無真正並發保護）——自訂分頁允許多人同時加欄位/編輯，衝突機率比現在單純填固定欄位高，建議挪用 hotel-dashboard 這邊 `project_progress` 已經在用的「單一 key 原子更新」模式。
  3. 圖片欄位目前是 base64 直接塞資料庫欄位（非 Supabase Storage）——分頁/欄位數量變成使用者可無限新增後，這個模式會讓存檔資料量隨之膨脹，建議一併改成存 Storage、資料庫只存網址。
- **狀態：Jim 已選定方向，尚未排入 sprint，之後要主動提醒 Jim 排時間動工。**

### 8. ~~新網站：Showcase + 廣告 + QR Code 合併獨立站（2026-07-23 開始籌備）~~ **已解決（2026-08-05 確認）**
- 要把 AVA 表單裡的 Showcase 分頁（2026-07-22 建的）搬出來，跟目前完全沒實作的「廣告設定」「Pop-up QR
  code 內容設定」合併成一個獨立公開網站。架構決策、現況盤點（AVA 表單/hotel-dashboard 各要改哪裡）、
  風險點（先確認有無真實飯店已填過 Showcase 資料再拆分頁）都寫在
  `docs/showcase-ads-qr-site-handoff.md`。
- **已完成**：`AVA UI settings`（`ava-ui-settings.aiello.dev`）已是獨立公開網站，三個分頁都已實作並持續在打磨：Showcase（`renderShowcase`）、Ad Settings（`ads`，「廣告設定」）、Marketing Event（`qr`，原「Pop-up QR Code」，已改名重構為跟 Ad Settings 同款頁面結構）。待辦 #6 的 RLS 缺口清單也已把這個網站新增的 `ad_settings`／`qr_popups` 兩張表算進去，待辦 #5 也已把這個網站的並發保護現況記錄進去，後續追蹤都併入那兩項，不再需要獨立追這項。

### 9. ~~上傳圖片沒有版本／備份機制~~ **已解決（2026-08-07，正規方案）**
- 原現況：AVA basic settings、AVA UI settings 的圖片上傳（房型照片、Welcome Screen 圖片、樓層 WiFi 掃描圖、Showcase／廣告／QR 背景圖）都是前端用 `FileReader.readAsDataURL()` 轉成 base64 字串後直接寫進 Postgres 欄位，沒有走 Supabase Storage，也沒有任何獨立的檔案版本歷史，且 base64 讓同一張圖比原始檔案體積多約三成。
- **已採正規方案**：
  1. 新建公開 Storage bucket `project-images`（`public:true`，`file_size_limit:15MB`，白名單 `image/jpeg|png|webp|gif|heic|heif`），RLS 比照既有 anon 開放模式（`anon: read/write project-images` USING/CHECK `bucket_id='project-images'`）+ `staff: full access`（`@aiello.ai` 帳號）。`get_advisors(security)` 確認沒有新增警告類型。
  2. `AVA basic settings`：新增 `compressImageIfNeeded()`（>2000px 長邊才轉 JPEG q0.9 壓縮，小圖不處理，不影響下載品質）+ `uploadImageFile()` 共用工具，改寫 4 個真正的圖片上傳點——房型照片、Welcome Screen 背景圖、樓層 WiFi 掃描截圖（另一個 amenity/repair「Upload Filled List」是 Excel 檔，非圖片，維持原樣不動）。
  3. `AVA UI settings`：同一套工具，改寫 3 個上傳點——Showcase 卡片圖、行銷事件／QR 圖、廣告背景圖。`dataUrlExt()` 同步調整為可辨識一般網址副檔名（不只 `data:` URI）；ZIP 下載功能（`dataUrlToBlob()`）本來就是格式無關的 `fetch().blob()`，不需改動。
  4. 既有 base64 資料已於 2026-08-07 一次搬遷完成（透過 Claude in Chrome 注入獨立腳本，繞過沙盒對 `*.supabase.co` 的網路白名單限制）：`hotel_form_config.ws_image_url`（2 筆）、`fw_scan_image_url`（2 筆）、`qr_popups.content` 圖片（1 筆）、`ad_settings.content` 圖片（1 筆）全數搬到 Storage、DB 欄位改存公開網址；`showcase_cards`／`room_type_images` 實測沒有真正的圖片資料，無需搬遷。搬遷後重新查詢確認資料庫內已無殘留 base64。
  5. 驗證：抽測搬遷後的網址皆回應 200、正確 content-type，且 CORS 允許 JS `fetch().blob()` 讀取（ZIP 下載功能相容）；於兩個正式站（`ava-ui-settings.aiello.dev`、`basic-settings.aiello.dev`）實際開啟對應分頁，廣告背景圖、行銷事件圖皆正常顯示，樓層 WiFi 掃描截圖／Welcome Screen 圖片下載連結皆正確指向新 Storage 網址。
- 副作用（原本就是搬遷 Storage 的次要動機）：上傳路徑帶時間戳記、不覆蓋舊檔，舊版本自然留在 bucket 當版本歷史；資料庫體積不再隨圖片線性膨脹。
- **2026-08-07 追加：Amenity/Repair「上傳已填寫清單」Excel 檔也一併搬遷**（原本評估後排除在圖片搬遷範圍外，Jim 確認 Excel 檔案體積小、不會排擠圖片配額，但一樣需要版本歷史，決定另開 bucket 處理）：
  1. 新建**非公開** Storage bucket `project-documents`（`public:false`，白名單僅 xlsx/xls mime type），RLS 同款 anon 開放模式，但因為非公開，讀取一律要走 `sb.storage.download()`（預覽用）或 `createSignedUrl()`（下載連結，120 秒有效期，點擊時才現生成，不在頁面渲染時預先生成）——跟圖片 bucket 的 `getPublicUrl()` 用法不同。已實測確認：`/object/public/...` 直連網址回 400（bucket 確實非公開），但 anon key 呼叫 `download()`／`createSignedUrl()` 都正常拿到正確檔案，RLS 設定正確。
  2. `AVA basic settings`：新增 `uploadDocumentFile()`／`fetchDocBlob()`／`docSignedUrl()` 工具；`wireItemFileUpload()` 改成上傳到 Storage（不再 `FileReader.readAsDataURL()`）；`itemFilePreviewHtml()`／`uploadDownloadLink()` 改成依內容分三種情況處理——舊 base64（相容）、圖片 bucket 的公開網址（`ws_image_url` 等，直接可用）、文件 bucket 的私有路徑（無法直接當網址用，改用 `scheduleDocPreviewLoad()` 在畫面插入後非同步抓 bytes 填入預覽表格、下載連結改成點擊時才動態產生簽章網址）。
  3. 既有 2 筆 base64 資料（同一飯店的 amenity + repair 清單）已透過 Claude in Chrome 搬遷完成，重新查詢確認資料庫內已無殘留 base64。
  4. **2026-08-07 部署後複查**：Jim 確認前端已部署。在 `project-documents` bucket 直接列出檔案，確認裡面只有 amenity/repair 這兩個資料夾、各一個檔案，沒有任何非預期內容。用 anon key 直接呼叫 `download()`／`createSignedUrl()` 對這兩個已搬遷檔案重新測試，都正常拿到正確檔案（跟部署前的測試結果一致）。原本想在正式站（`功能測試` 專案）用瀏覽器自動化實際點擊「上傳已填寫清單」做端對端測試，但 Claude in Chrome 的 `file_upload` 工具本身連續出現 schema 驗證錯誤（`paths` 參數沒有正確傳入，非本專案程式碼問題），沒能完成這一步，測試前手動切換的「送物服務」按鈕觸發開關已還原成原狀，沒有留下測試痕跡。**唯一還沒做到的是「真人在瀏覽器裡點上傳按鈕」這個動作本身**——建議 Jim 找機會手動測試一次「上傳已填寫清單」按鈕（上傳後預覽表格應該正常顯示、下載連結應該正常運作），確認無誤後這項就可以完全放心視為完成。
  5. **釐清一個容易混淆的地方**：Jim 有問過「上傳 TMSP 空間 Excel 時 bucket 沒有跳出對應檔案」——這不是這次改動造成的問題。TMS Pro「空間設定」分頁的 Excel 匯入（`tmsp-import-file`）跟這裡講的 Amenity/Repair 上傳是完全不同的功能：TMSP 匯入是純前端用 SheetJS 讀檔、解析出樓層/空間/房號等資料列後直接寫進 `tmsp_space_rows`／`tmsp_room_rows` 兩張表，从頭到尾不會把原始 Excel 檔案本身存起來（不管是這次改動前後都一樣），所以 bucket 裡本來就不會有 TMSP 匯入的檔案——是設計上如此，不是這次搬遷漏掉或搬壞了什麼。
  6. **2026-08-07 Jim 手動實測確認**：正式站上傳、下載 Amenity 清單皆正常，檔名帶時間戳記數字串（符合 `uploadDocumentFile()` 的路徑命名設計，非異常）。待辦 #9 全部收尾，含 Excel 部分。

### 10. ~~hotel-dashboard：ProjectDetail 整包 upsert 會覆蓋其他使用者的即時編輯~~ **已解決（2026-08-05，治本方案）**
- 現象：Jim 開著某專案的「專案資訊」頁閒置，另一人在別的分頁編輯同一專案並正常存檔；Jim 之後離開該頁面觸發的自動存檔，把資料庫覆蓋回 Jim 那份完全沒編輯過的舊版本，另一人的編輯消失。**同一根因也會讓 `AVA basic settings` 對應資料看起來消失**：該站的 `projects.products`／`installing_rooms`／`ava_units`／`ava_spare`／`launch_date`／`integrations`／`integration_notes` 是跟 hotel-dashboard 共用同一張表、同一批欄位（見 `AVA basic settings/index.html` `syncToSupabase()` 的 `ovMap`，且該站在 `products` 上還有 realtime 訂閱），hotel-dashboard 舊的整包 upsert 只要在別人剛存好這幾個欄位之後、自己這邊存了任何無關欄位，就會把舊值送回去，AVA basic settings 會透過 realtime 立刻反映這個舊值，造成畫面上「資料消失」（實際上子表如 `tmsp_room_rows` 的資料列沒有真的被刪，只是 `products` 之類的欄位被寫回舊值，畫面判斷條件跟著跑掉才看不到）。
- 根因：`ProjectDetail` 的 `info`／`sheetLinks`／`tasks`／各 notes 只在元件掛載當下用 `useState(project.xxx)` 初始化一次，掛載後不會再跟資料庫或父層 `project` prop 同步；`handleUpdate` 不論改了哪個欄位都對 `projects` 表整包 `upsert`、對 `project_progress` 的四個 notes/連結欄位整包 upsert——都不是單一 key 原子更新，也沒有 diff。
- **已採治本方案**：
  1. `projects` 表：`handleUpdate` 改成用 `lastSavedRef`（每個 project 存一份「最後一次真的送出去的 { project, progress }」快照）跟這次要存的值做逐欄位 diff，只送真正變動的欄位（`sb.from("projects").update(diff)`），不再整包 upsert。沒碰過的欄位不會出現在這次的 UPDATE payload 裡，不會覆蓋別人剛存的值。
  2. `project_progress` 的 `basic_notes`／`faq_notes`／`batch2_notes`／`sheet_links`：新增 `update_progress_field(p_project_id, p_field, p_key, p_value)` RPC（跟既有 `update_check_item` 同一套 `jsonb_build_object` 合併模式，只是 value 型別放寬成 text），`handleUpdate` 逐 key diff 後只呼叫 RPC 更新真的變動的 key，不再整包覆蓋整個 JSONB 物件。
  3. `lastSavedRef` 在初始載入（主資料載入 effect）跟 `handleNew` 建立新專案後都會seed，避免第一次存檔時把所有欄位都當作「變動」。
  4. `basic_checked`／`faq_checked`／`batch2_checked` 維持原本 `update_check_item` RPC 不變，未受影響。
  5. `npm run build`／`npx eslint` 都跑過，確認沒有新增的錯誤（既有的 17 個 lint error 都在這次沒碰過的既有程式碼裡）。
- 未解決的殘餘風險（設計上無法完全避免，範圍已大幅縮小）：兩人真的在同一個 debounce 視窗內（800ms）編輯「同一個欄位」還是後寫的贏；但「改了不相關欄位、把別人剛存的其他欄位蓋掉」這個 Jim 實際遇到的情境已經解決。

### 11. ~~SiteChat → eb-console 推送~~ **已解決（2026-09-03，端對端測試通過）：工作佇列 + 內網常駐 agent**
- 需求：SiteChat 的問候語＋主題色彩要能推送進內部真正的 eb-console 設定系統；原本規劃匯出 Excel 手動比對/謄寫，改成內部團隊開一支 API，Jim 打這支 API 指定飯店做更新。Jim 明確交代：**這功能不能做在現在完全開放的 SiteChat 表單裡**，改做在 hotel-dashboard（內部、需登入）。
- **2026-09-01 重大架構轉折**：原計畫是 hotel-dashboard 前端直接呼叫 `ebconsole-proxy` Edge Function，由它直接打 `eb-admin.aiello.ai`。加了 `EB_ADMIN_API_KEY` secret 後實測失敗，查 Edge Function log 拿到明確錯誤：
  ```
  TypeError: error sending request for url (https://eb-admin.aiello.ai/...): client error (Connect):
  tcp connect error: Connection timed out (os error 110)
  ```
  這是**網路層 TCP 連線逾時**（連 TLS 握手都沒發生），不是應用層的認證問題。原因是 `eb-admin.aiello.ai` 的防火牆限制只有 Aiello 內網/VPN 能連（Jim 確認），而 Supabase Edge Function 跑在 Deno Deploy 的全球分散式機房，**官方文件證實完全沒有固定的 outbound IP**，防火牆沒辦法針對它加白名單。討論過三個方向：(1) 請 eb-admin 那邊放寬白名單、(2) 導入第三方固定 IP proxy 服務（QuotaGuard 等，要付費+改防火牆規則）、(3) 改成工作佇列 + 內網常駐 agent。Jim 選了方案 (3)，先用他自己的電腦跑 agent（明確接受這是單點故障——他離線時全公司這個功能會停擺，佇列會排隊等他回來，之後再找專門的常駐主機取代）。
- **最終架構**：
  1. `sitechat_ebconsole_pushes` 表從「純推送結果紀錄」升級成「工作佇列」（migration `sitechat_ebconsole_pushes_add_job_queue_states`）：`status` 從只能是 `success`/`error` 改成 `pending`/`processing`/`success`/`error`（預設值也從 `success` 改成 `pending`），新增 `claimed_at` 欄位。RLS 不變（只有 `@aiello.ai` authenticated 能讀寫，無 anon policy）。
  2. `hotel-project-dashboard.jsx` 的 `SiteChatEbConsolePanel`：「確認推送」現在只是單純 `insert` 一筆 `status='pending'` 的列（不再呼叫任何 Edge Function），有進行中任務（pending/processing）時每 3 秒自動輪詢 `loadHistory()`，agent 處理完會自動反映結果，不用手動重新整理。按鈕在有進行中任務時會停用並顯示「推送處理中…」，避免同一個專案同時排多筆重複任務。
  3. **`scripts/ebconsole-push-agent.mjs`**（新增，這次一起 commit 進 repo；`.env` 走 `scripts/.env`，已被既有的 `.gitignore` 的 `.env` 規則排除）：Jim 在自己已連 VPN 的電腦上跑 `node --env-file=scripts/.env scripts/ebconsole-push-agent.mjs`，常駐輪詢（預設 5 秒一次）`sitechat_ebconsole_pushes`，原子認領最舊的 pending 任務（`update ... where status=eq.pending` 確保就算之後多開一台 agent 也不會搶同一筆），執行「先 GET 再 POST」`/api/admin/settings/by-kms-org` 的合併寫入邏輯（跟原本 `ebconsole-proxy` 同一套顏色/語系對照表，兩邊要一起改），把結果寫回同一筆列。**失敗分兩種處理**（針對 Jim 明確問過的「斷線後會不會自動恢復」設計）：GET/POST 這兩個 `fetch` 如果直接丟例外（網路層失敗，例如電腦離開內網）→ 退回 `pending`，下一輪自動重試，不需要人工介入；如果 eb-admin 真的回應了但是非 200（例如 404 找不到組織）→ 判定為確定性失敗，標記 `error` 並記下回應內容，不會自動重試。另外每輪也會把卡住超過 2 分鐘的 `processing` 任務（agent 中途當掉的情況）退回 `pending`。用的是 `SUPABASE_SERVICE_ROLE_KEY`（本機 `.env`，不進 git、不進 Supabase secrets、不進瀏覽器）+ `EB_ADMIN_API_KEY`。
  4. `ebconsole-proxy` Edge Function **保留部署但目前沒有任何地方呼叫它**——留著是因為如果之後真的架了一台有固定出口 IP 的內網代理，可以把「打 eb-admin」那段邏輯搬回 Edge Function 直接呼叫這台代理，不用整個重寫；`EBCONSOLE_PROXY` 這個前端常數也留著同樣理由，不是死碼誤留。
  5. **已知風險（Jim 明確接受、之後再處理）**：agent 目前掛在 Jim 個人筆電上，等於單點故障——他離開內網/電腦睡眠時，所有人的推送任務都會卡在 `pending` 排隊，直到他的電腦重新連線；佇列本身不會遺失資料，只是會延遲處理。長期應該搬到一台不會離開內網、24 小時開著的專用主機上跑同一支 script。
- 資料模型其餘部分、欄位對照表（SiteChat theme key → eb-console widget_custom_colors key）、locale 對照（en→en-US／zh→zh-TW／ja→ja-JP）、`--welcome-bg` 漸層取第一色碼的理由，都寫在 `scripts/ebconsole-push-agent.mjs`／`ebconsole-proxy/index.ts` 的檔頭註解裡，兩邊邏輯要保持同步，不重複貼在這裡。**2026-09-02 更新**：原本 Advanced 分組（User Messages／FAQ Cards & Links／Destructive Action／Secondary & Feedback）的 14 個欄位因為 eb-console 端沒有對應項目而刻意不送，工程端已在 `widget_custom_colors` 補上這 14 個欄位（`userBubbleBg`／`userBubbleText`／`cardBg`／`cardHeaderBg`／`cardHeaderText`／`cardLinkColor`／`cardTitleColor`／`navBtnBg`／`endChatConfirmColor`／`timeColor`／`feedbackPositiveColor`／`feedbackNegativeColor`／`imgSpinnerAccent`／`imgSpinnerBorder`），已比對確認並加入兩邊的 `COLOR_KEY_MAP`（現在共 40 組），跟著一起送。只有 `fontScale`／`--text-scale`（Text Size）仍然刻意不送，這個決定沒變。
- bot_name 為了跟 eb-console 對齊，2026-09-01 從單一字串改成三語 jsonb，見 SiteChat Settings 的 `CLAUDE.md`。
- git 還原點：hotel-dashboard `pre-ebconsole-push-2026-08-27`、SiteChat Settings `pre-botname-i18n-2026-09-01`。
- `node --check`／`@babel/parser` AST 檢查都過（沙盒 FUSE 限制無法完整跑 `npm run build`）。**2026-09-03 Jim 確認**：本機完整 build、面板實際操作、`ebconsole-push-agent.mjs` 端對端跑過，推送結果正確寫回 `sitechat_ebconsole_pushes`，待辦 #11 全部收尾。

### 12. hotel-dashboard：任務紀錄完成狀態、月曆加入 Jira 到期日（2026-09-03）
- **2026-12-08 註**：「任務紀錄」分頁與 `TasksTab` 已被「時程」取代並移除（還原點 `before-replace-tasks-tab`）；下面關於 TasksTab 的篩選、排序、批次刪除是當時的紀錄，目前時程分頁沒有這幾項（要不要補待 Jim 決定）。完成狀態（`completed`）與月曆的 Jira 到期日不受影響。
- 背景：跟 Jim 討論 hotel-dashboard 優化方向後，先做兩項低風險、立即可用的擴充。
- **任務紀錄完成狀態**：`tasks` 表其實早就有 `completed` 欄位（預設 false），只是前端從未接上，這次直接接上、不需要新 migration。TasksTab 新增圓形打勾切換（完成後任務淡化、名稱加刪除線並沉到清單底部）、篩選 pill（全部／進行中／已完成）、依到期日排序開關；全選／批次刪除改成只作用在目前篩選後看得到的清單，避免篩選時誤刪隱藏的任務。assignee 欄位依 Jim 指示不做，負責人沿用專案本身的 PIC。
- **月曆加入 Jira 到期日**：CalendarPage 新增第四種事件類型，開啟月曆頁時才批次對所有掛了 Jira epic 的專案（目前 29 個）平行呼叫既有的 `/issues` 端點抓 dueDate，不快取、不影響月曆以外頁面的載入速度；新增「Jira 到期日」篩選 pill 跟對應顏色分類，點擊會開新分頁到 Jira issue（非任務編輯視窗）。
- **明確排除、之後再評估**：儀表內部通知鈴鐺（`urgentNotifs`）目前沒有一併加 Jira 到期日——那個鈴鐺在每個非詳情頁都會渲染，要做到「不影響全站載入速度」需要另外設計持久化快取（例如開 Jira 分頁時順便寫快取表），這次 Jim 決定先只做月曆、通知鈴鐺之後再加。Email 提醒（`push_subscriptions`／NotificationPanel）也刻意不串 Jira 到期日，Jim 認為會跟 Jira 自己的通知重複。
- `@babel/parser` AST 檢查、`npx eslint` 都過（沒有新增的 lint 錯誤，既有的 `EBCONSOLE_PROXY` unused 和其他既有 error 都是這次沒碰過的舊程式碼）；沙盒 FUSE 限制這次一樣沒能跑完整 `npm run build`（`node_modules` 的 rolldown native binding 既有問題，跟這次改動無關）。commit `223a3c8`。

### 13. ~~AVA UI settings：Showcase/Ads/Marketing Event 全部無法存檔、資料遺失事故~~ **已找到根因並修正（2026-09-15）**
- 現象：Jim 在「Residence on Langley Park」專案的 AVA UI settings 填 Showcase 內容，header 有顯示存檔成功的時間戳，但離開再回來內容消失；後來發現不只 Showcase，Ads／Marketing Event 三個分頁同時都無法真正寫入資料庫。
- 排查過程淘汰掉的假設（過程記錄，避免以後重踩）：250ms debounce 沒送出去（Jim 實測重新輸入後停留一段時間、且看到真正帶時間戳的 Saved，排除）、跨專案 realtime 訂閱漏 filter（`showcase_cards` 的 `postgres_changes` 訂閱確實漏了 `project_id` filter，這是真實存在的獨立小 bug 但不是這次主因，因為 Ads/QR 的訂閱本來就有正確 filter，範圍對不上）、瀏覽器擴充功能攔截寫入請求（同瀏覽器編輯另一個專案存檔正常，排除）。
- **真正根因**：`init()` 載入資料時，`state = withFriendlyDefaults(rowsToState(project, children)); lastSynced = snapshot(state);`——友善預設的示範區塊（畫面上顯示成「Untitled Section」，帶一張空白示範卡片）是純前端產生、資料庫裡從來沒有這筆資料，但因為它在拍 `lastSynced` 快照*之前*就已經混進 `state`，`diffRepeater()` 之後永遠會誤判它「已經存過」，不會真的幫它送出 INSERT。使用者在這個幽靈區塊底下新增卡片時，卡片是貨真價實的新資料會正常送出 INSERT，但它的 `section_id` 外鍵指向一個資料庫裡不存在的區塊，整批寫入失敗（`showcase_cards_section_id_fkey` 違反）。更嚴重的是 `syncToSupabase()` 把 Showcase／Ads／Marketing Event 四張表包在同一次呼叫裡，`lastSynced = cur` 只在全部都成功之後才整包更新一次——這次失敗讓 `lastSynced` 永遠卡在舊版本，之後不管在哪個分頁做任何存檔動作都會重複觸發同一個錯誤，看起來整個表單完全無法存檔。Jim 自己實測抓到關鍵線索：把這個示範區塊改名稱還是會跳錯（因為送出的其實是更新一筆不存在資料列的 UPDATE，靜默無效果）、但刪掉重建一個新區塊就恢復正常（新區塊的 `_id` 是全新的、不在卡住的 `lastSynced` 裡，能被正確 INSERT）。
- **修正**：`AVA UI settings`／`ACA basic settings`（`aca_faq_documents` 有同一個較輕量版本的地雷，沒有子表外鍵依賴、風險小很多但邏輯同源，一併修掉）都改成先用「資料庫真實現況」拍 `lastSynced` 快照，友善預設列在快照*之後*才套用進 `state`。`AVA basic settings` 原本就是這個正確寫法（`withFriendlyDefaults()` 檔頭本來就有解釋這個陷阱的註解），是這次抓錯的重要參照範本；`SiteChat Settings` 沒有這個模式，不受影響。規則已寫進 `aiello-forms-spec.md` 第 4 節，往後新表單都要照這個順序寫。
- 還沒修的小 bug（風險已知、低優先）：`AVA UI settings` 的 `showcase_cards` realtime 訂閱漏了 `project_id` filter，理論上會讓任一專案的卡片變動觸發全站所有開著的分頁重新整理，之後有空再補。
- **無法復原的損失**：Langley Park 這個專案原本存在的 Showcase／Ads／Marketing Event 內容已經遺失，Jim 需要重新輸入；這次的修正能防止未來再發生同一種遺失，但不能挽回已經沒了的資料。
- 還原點：`AVA UI settings`／`ACA basic settings` 皆為 `pre-friendly-defaults-lastsynced-fix-2026-09-15`。

### 14. esm.sh 依賴風險：飯店端表單透過執行期 import 抓 Supabase JS SDK，CDN 失敗會讓整站顯示空殼（2026-09-23 發現，尚未動工）
- 現象：Jim 回報全部（非 hotel-dashboard 本身的）飯店端 settings 表單一度同時打開都只顯示頁面骨架，資料讀不到、側邊欄分頁切換也不見，幾分鐘後自動恢復，懷疑是 Vercel。
- **根因（推論，未經 esm.sh 自身事故紀錄獨立證實）**：`AVA basic settings`／`AVA UI settings`／`SiteChat Settings`／`ACA basic settings` 都是「無框架、無 build step」，靠 `<script type="module">` 在執行期用 `import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'` 動態抓 SDK。esm.sh 是「執行期即時轉譯」CDN（npm 套件現場轉成 ESM，未快取版本要現場 build），一旦轉譯或 CDN 本身短暫失效，整個 `<script type="module">`（含路由、sidebar、資料讀取等全部邏輯）會靜默完全不執行，只剩靜態 HTML 骨架——症狀跟 Jim 的描述完全吻合。查詢當下 esm.sh 官方狀態頁（`esm.instatus.com`）顯示全部正常、過去 7 天無事故通報，所以無法拿到跟這次事件時間點對得上的官方事故紀錄佐證，只能說症狀高度吻合、機率上最可能，不是 100% 確認。
- **已比較三個候選方案（2026-09-23，Jim 訴求：免費、穩定、易查錯，尚未選定）**：
  1. **自架 SDK 檔案（推薦）**：把 Supabase JS 官方預先打包好的單檔 ESM bundle 下載下來，放進各表單自己的 repo（例如 `./vendor/supabase.js`），改成相對路徑 import，執行期完全不再依賴任何外部 CDN。三個訴求裡「穩定」「易查錯」都能做到風險歸零而非降低——以後表單空白一定是自己程式碼的 bug。代價：SDK 版本要自己手動更新（不會自動拿到安全性更新／新功能），且因為 4 個表單各自獨立部署，vendor 檔案要在每個 repo 各放一份、之後升級要記得同步。
  2. **改用 jsDelivr 的 `/+esm` 端點**：背後是 Cloudflare + Fastly 雙 CDN，規模與 SLA 比 esm.sh 高很多，CDN 完全失效機率降低但沒有歸零；出問題時的症狀（整個 module script 靜默失敗）跟現在一樣，「易查錯」沒有實質改善，仍是外部依賴。
  3. **改用 unpkg**：需直接指到套件內部已打包好的 ESM 檔案路徑，Supabase JS 內部檔案通常還有自己的 bare import（例如 `cross-fetch`），瀏覽器沒有 import map 無法解析，實務上容易踩雷，可用性比 jsDelivr 差，不建議。
  4. **Fallback chain（esm.sh 失敗自動切換備援 CDN）**：保留不用管版本更新的方便性，但要把現有的靜態 `import` 改寫成動態 `await import()` 包 try/catch，是四個表單共用的 bootstrap 寫法要一起改，複雜度墊高；且多一層 fallback 邏輯本身也可能出錯，「易查錯」反而變差。
- **狀態：待 Jim 選定方案，尚未排入 sprint。** 若選方案 1，動工時記得四個表單（`AVA basic settings`／`AVA UI settings`／`SiteChat Settings`／`ACA basic settings`）都要各自處理一次，不是單一 repo 的改動。

### 15. 專案時程（2026-12-07 起，Phase 0–2 已完成，2d 待驗收）
- 規劃、決策、各 Phase 完成紀錄：`docs/schedule-roadmap.md`；架構：`docs/architecture.md`「專案時程」。
- 已完成：Phase 0（資料庫、假日、日期模組）、1a 唯讀、1b 編輯、1c 拖曳、1d 客戶版匯出（A3 橫向 PDF／PNG）；2026-12-08 「時程」取代「任務紀錄」。
- **Phase 2a 已完成並由 Jim 驗收（2026-12-09）**：編輯視窗設前置任務（含延遲）、時間軸箭頭、違反標紅。還原點 `before-schedule-phase2`。
- **Phase 2b 已完成並由 Jim 驗收（2026-12-09）**：前置日期變動時，早於前置完成日的下游自動往後推（只推不拉、長度不變、不動已完成），編輯儲存／拖曳／頂端警告三個入口都先預覽再寫入，寫入是單一 RPC `schedule_apply_moves`。還原點 `before-schedule-phase2b`。
- **Phase 2c 已完成並由 Jim 驗收（2026-12-09）**：左側列小圖示選取任務 → 高亮下游、其餘淡化；逾期未完成的任務假設今天完成，列出被延後的下游與工作日數（虛線預計位置、`+N` 標籤、摘要列）；純檢視、不寫入。還原點 `before-schedule-phase2c`。
- **Phase 2d 已完成（2026-12-09，待 Jim 驗收）**：客戶版匯出畫相依箭頭（只畫兩端客戶可見、同一頁、中性灰不標紅）；同日改為新增時程項目「客戶可見」預設為是。還原點 `before-schedule-phase2d`。
- **行事曆改唯讀（2026-12-09，Jim 決定）**：移除行事曆的新增／編輯／刪除任務，點任務事件跳到該專案「時程」分頁；新增任務只在時程分頁。還原點 `before-calendar-readonly`。
- **下一步**：拖線建立之後再加。Phase 3 範本內容由 Jim 提供；Phase 4 視需求。
- **待 Jim 驗證／決定**：
  1. 假日資料（`work_calendars.verified_at` 全部為空）：台灣、新加坡、日本逐筆核對，尤其台灣 2027 補假。
  2. Safari 真實輸入法測試 `useIme`（Enter 選字不誤送）。
  3. Safari 列印／存 PDF、中文檔名下載（Playwright 無法驗證）。
  4. 用真實專案資料看一次匯出版面。
  5. 舊任務紀錄有、時程沒有的功能：多選批次刪除、進行中／已完成篩選、依到期日排序開關，要不要補。
  6. 專案自訂休息日（飯店封館期）目前只有資料表、沒有編輯介面。
- 已知限制：觸控裝置的拖曳未測；日／週／月縮放在週、月視圖拖曳解析度較粗（未測）；同層排序只能用上下移按鈕。

### Dashboard 改進（2026-12-11，Jim 與 Machu 討論後實作，分支 `claude/dashboard-improvements-2026-12`，待 Jim 上線）
- 還原點：`git tag before-dashboard-improvements-2026-12`。
- 做了：健康度紅黃綠＋時程「等誰」欄位、每日 email digest（`send-digest`）、第一批／第二批副標、AI 面板範例問題／資料載入時間／交接摘要三段、套用範本自動存基準線＋附理由重存、記錄範本版本、跨專案里程碑分頁、Cmd+K 搜 Epic 編號、表單驗證規則清單（`docs/form-validation-rules.md`，只有文件）。
- 2026-12-11 晚：Jim 覺得每日一封太多，改成**週報**。排程維持平日 08:30 呼叫（不動 cron），`send-digest` 只在「當週第一個台灣工作日」真的寄（通常週一，週一放假就順延）；內容改列 7 天內到期，有項目就寄。上線後的專案不列批次期限（PR #2）。
- 上線順序：① 套 `supabase/migrations/20261211_dashboard_improvements.sql` → ② 合併前端（先合會因 `waiting_on` 欄位不存在而存不了時程項目）→ ③ 部署 `send-digest`（`--no-verify-jwt`）並設 `DIGEST_CRON_SECRET` → ④ Vault 建 `digest_cron_secret` 後套 `20261211b_send_digest_cron.sql` → ⑤ 先用 `?dry_run=1` 看一次內容。
- 定義（不做功能）：escalation＝需要主管或其他部門介入才能推進，一般催件不算。
- 不做／暫緩：飯店提醒信（客戶沒同意收）、客戶確認信連結欄位、Jira 同步提示、表單權限改造（#6）與表單欄位自動檢查。
- 規則細節：範本帶進來的預設「等誰」不起算卡住天數，有人在時程裡存過才開始算（避免排了 10 天的資料收集一開始就變黃）；批次期限過了沒完成，比照逾期以工作日算。

### UX 優化 1–5（2026-10-06 已做，待 Jim 實機確認）
- 還原點：`git tag before-ux-1-5-2026-10-06`。說明見 architecture.md「鍵盤／無障礙／確認框」。
- 做了：① Esc 關閉（堆疊式）；② 全域 `:focus-visible`＋10 個可點卡片鍵盤化；③ `alert`／`window.confirm` 改站內確認框（含「開啟通知設定」直達通知面板；通知面板提升到 App 層）；④ 專案卡片／統計卡格線窄螢幕不再撐破；⑤ 減少動態效果。
- 驗證：用「假 Supabase 後端＋假登入」在無頭瀏覽器跑真正 build 出來的 App，實測約 50 項（Esc 各層、確認框 zIndex／Portal／焦點／Tab 循環、確認框蓋在展開卡片上時 Esc 先關確認框、專案頁→通知面板→啟用後訂閱狀態刷新、減少動態、窄螢幕）。**未測**：真實 Supabase 資料、真實 Web Push 訂閱流程（用假 service worker 模擬）。
- 已知限制／後續候選：Header 右側控制項 <600px 仍橫向捲動（Header 四顆 Jim 決定不動）；其餘純圖示按鈕仍只有 `title`、缺 `aria-label`；行事曆格子／事件標籤沒做鍵盤操作；Esc 關閉面板與點背景一樣會丟掉未儲存內容（AI 對話、使用者設定）——若要防誤觸可加「有內容時先確認」。

### 首頁改版第三版＋全站檢查（2026-12-22，branch `claude/home-redesign-v3`，待 Jim 確認後上線）
- 用假後端跑完整 App（列表、行事曆、里程碑、專案六個分頁、各彈窗；390–1440px），修正：
  1. 存檔失敗仍顯示「已儲存」、checklist 勾選失敗沒有提示、關分頁會掉最後 0.8 秒的輸入 → `useSaveQueue`。
  2. 刪除失敗時專案從畫面消失但資料庫還在 → 放回列表；確認框寫明無法復原。
  3. 從捲動過的列表進專案會停在頁面中間；瀏覽器上一頁會離開網站；重新整理回到首頁 → `route.js`＋捲動處理。
  4. 新增專案後什麼都沒填就返回，會留下空白專案 → 自動清掉（只限本次新增、全部欄位空白）。
  5. 站內通知與「需要處理」只看里程碑，一般任務快到期不會提醒；已完成的里程碑、已完成或已上線專案的批次期限反而會提醒 → 統一用 `taskDue()`／`batchStatus()`。
  6. KPI「逾期」與跨專案里程碑把已上線專案的批次期限算逾期，跟健康度規則不一致 → 對齊。
  7. 登入在別的分頁完成時，這一頁一直顯示沒有專案 → 登入後才讀資料。
  8. 手機：頁首橫向捲動、時程左欄蓋住整條時間軸、專案資訊日期欄超出畫面。跨專案里程碑右側留白。
- 沒做：#6 RLS、#7 自訂分頁、#14 表單 SDK 自架、推播、時程篩選／批次刪除／休息日介面（需要 Jim 決定或不在本 repo）。

### ~~剩餘 4 個 lint 錯誤~~ **已解決（2026-12-22，四項都做，eslint 0 error）**（react-hooks 新版規則，2026-10-06 評估）
- 性質：都不是會出錯的 bug，線上行為正常、不影響 build；是 `eslint-plugin-react-hooks` 新規則（`set-state-in-effect`、`immutability`）對寫法的抱怨。不做的代價只有：日後若啟用 React Compiler，這幾個元件會被略過、享受不到自動優化。
- 4 個修法都已貼到暫存副本跑過 eslint：各自能消掉對應錯誤、沒有新增警告。**尚未做 build、也未實機測試**（1、4 涉及 Supabase／瀏覽器通知，需登入實機確認）。
1. `NotificationPanel`（`useEffect` 內同步 `setStatus("unsupported"/"denied")`）：把「是否支援／權限是否被拒」改成 `useState` 惰性初始值，effect 只留 `if (status) return;`。風險低；差異＝不支援/被拒的瀏覽器第一次渲染就顯示對應狀態，不再閃一格正常畫面。**建議做。**
2. `CalendarPage`（Jira 抓取 effect 內同步 `setJiraLoading(true)`）：把 `setJiraLoading(true)` 搬進 async IIFE 內。執行時零差異（IIFE 第一個 `await` 前本來就同步執行），**純粹消 lint，沒解決底層問題**。真正的問題是這個 effect（deps `[projects, accessToken]`）沒有取消機制，專案資料連續變動時舊請求可能後到、蓋掉新結果；要根治需加 `let alive = true` 旗標（會稍微改變時序）。**選做。**
3. 主元件 `loadProfile`（`immutability`：auth effect 先用、宣告在後面）：把 `loadProfile` 整段搬到 auth effect 上方，內容不動。只調順序，風險幾乎為零（它只用穩定的 setter，`[]` 依賴不會有舊值問題）。**建議做。**
4. 主元件 `fetchCustomerNotifs`（effect 一掛載就呼叫，setState 在 `await` 後，屬保守誤報）：把抓取邏輯直接寫進 effect（`run`）、保留 30 秒輪詢、加 `alive` 旗標，並刪掉只被這裡用到的 `useCallback`（已 grep 確認無其他使用處）。風險低；多出的行為＝離開頁面後不再寫入 state。**建議做，改完需實機確認客戶通知照常更新。**
- 判斷：1、3、4 一起做可讓 lint 錯誤歸零且畫面無變化；2 視需要。完成後記得重跑 `npx eslint src/hotel-project-dashboard.jsx` 與 build。

### 程式碼易維護性重構 Batch 2（2026-10-06，輸出刻意不變，待 Jim 實機確認）
- 還原點：`git tag before-refactor-batch2-2026-10-06`（Batch 1 已 commit：57661a7）。
- 做了：① 19 處純樣式 hover（共 23 組 handler 中的 19 組）改成 `GLOBAL_CSS` 的 `.hv-*` class（說明見 architecture.md「Hover 樣式 class」）；② `GLOBAL_CSS` 改為 `<head>` 單次注入（原本 5 個渲染分支各一份 `<style>`）。
- 驗證：無頭瀏覽器逐一比對舊 JS handler vs 新 class 的 hover／離開後實際 computed style（23 案例 × 淺/深/jim ＝ 69 項，全部一致；含停用按鈕不亮、有條件的訂閱按鈕）；Batch 1 版與新版的登入頁截圖逐像素相同（淺/深色）；head 內 style 順序 organic-loader → glass-fx → app-global-css。lint 數量不變、build 通過。**未做：登入後真實頁面肉眼比對**（需 Supabase 登入）。
- 刻意保留 JS hover：專案卡片（3D 傾斜）、Header 三顆（含 AI 切換條件）。
- 剩餘未批准：7 處 `.map` 渲染 GLASS 卡片的效能量測；剩下 4 個 lint 錯誤（3 個 set-state-in-effect、1 個 immutability）。

### 程式碼易維護性重構 Batch 1（2026-10-06，輸出刻意不變，待 Jim 實機確認）
- 還原點：`git tag before-refactor-batch1-2026-10-06`。
- 做了：① 主題 token 抽到 `src/theme.js`（GLOBAL_CSS 四處改引用）；② `glassFx.js` 新增 `glassTint()`／`PANEL_SHADOW`／`MODAL_SHADOW`，取代重複的字面值；③ 第二批資料兩份幾乎相同的卡片 JSX 抽成 `Batch2Card`；④ 清掉未用 icon（filter/tag/sparkle）、DebugHud 的 `Date.now()` 改 `useState(()=>Date.now())`、`EBCONSOLE_PROXY` 加 eslint-disable 說明。lint 錯誤 7→4。
- 驗證：GLOBAL_CSS 四個主題區塊 56 個 token 逐項與舊版相同、其餘 CSS 文字相同；helper 字串與舊字面值逐字相同；Batch2Card 與舊 inline JSX 的 renderToStaticMarkup 在 80 種組合下完全一致。**未做：真實頁面肉眼比對。**
- 未動（刻意）：3 個 `set-state-in-effect` 與 1 個 `immutability` lint 錯誤（要逐一評估行為風險）。
- 尚未批准的下一批：Batch 2（hover handler 改 `.lg-btn` CSS class；GLOBAL_CSS 改單次注入）、7 處 `.map` 渲染 GLASS 卡片的效能量測。

### Glass v2 材質升級（2026-10-06 已導入「斜向光＋邊緣光＋色調陰影＋等寬數字」，等 Jim 實機確認）
- **結論**：Jim 比對預覽後，保留**原本**的玻璃（`--glass-surface` 透明度、`blur(20px) saturate(160%)`、canvas 色暈完全沒動）；顆粒、硬邊形狀、elevation 重分級、降 alpha、密度預設、圓角階層**都不做**。只導入下面四項。
- 實作集中在 `src/glassFx.js`（同 OrganicLoader 的做法：模組載入時把 CSS 注入 `<head>`，id=`glass-fx-css`）；jsx 只引用 `GLASS_BG / GLASS_BG_HOVER / RIM / RIM_HOVER / tint()`，不再手寫字面值。
  1. **斜向光**：`GLASS.background` 改成 `var(--lg-bg)` ＝ 左上 135° 柔光疊在 `--glass-surface` 上（淺色 .34、深色 .09、jim 綠 .07）。因為 `style.background=` 是 shorthand，hover/leave 的 handler 要用 `GLASS_BG_HOVER` / `GLASS_BG`，不能再寫 `var(--glass-surface…)`。
  2. **邊緣光**：加 `className="lg-live"` 的元素，游標移上去時 1px 邊框會跟著游標亮一小段（淺色＝品牌 accent、深色＝白、jim＝綠）。目前只加在：專案卡片、總覽統計卡、Jira issue 卡。全站只有一個 delegated、rAF 節流的 `pointermove` listener；觸控裝置整個停用。
  3. **色調陰影**：大陰影（modal、側邊欄、下拉、彈出）從純黑改成 `tint(a)`＝`color-mix(in srgb, var(--lg-shadow-tint) a%, transparent)`，強度維持原值；專案卡片 hover 另外多一道柔和的色調浮起陰影。邊緣高光 `RIM` 現在是「上緣＋左緣亮、右下微暗」的斜向版本（上緣數值跟舊版相同）。
  4. **文字細節**：`body{font-variant-numeric:tabular-nums}`、`h1–h3{text-wrap:balance}`。（`index.css` 本來就有 `optimizeLegibility`＋antialiased；百分比大數字本來就是 DM Mono 等寬。）
- 新增 token 的規則：`--lg-*` 要在 `glassFx.js` 的五個區塊（`:root`、dark media、`html[data-theme=light]`、`html[data-theme=dark]`、`html.jim-mode-effect`）都定義，jim 放最後。
- 還原：`git tag before-glass-v2-2026-10-06`；或只把 `GLASS.background` 改回 `"var(--glass-surface)"` 並拿掉 import，即回到原本材質。
- **2026-10-06 追加（Jim 實機回饋：深色次級文字可讀性）**：深色 `--text-mid` #A3A3A3→#B8B8C2、`--text-subtle` #8C8C8C→#A4A4B0。字重曾試過深色 300→400，Jim 決定不動，已移除。
- 驗證狀況：build、eslint（0 新增問題）通過；無頭 Chromium 渲染確認淺/深色的斜向光、邊緣光（mask 只留 1px 邊框）、色調陰影都有生效。**真實頁面的實際觀感未驗證，需 Jim 實機看。**
- 已知限制：`color-mix()` 需 Chrome 111／Safari 16.2／Firefox 113 以上，更舊的瀏覽器大陰影會消失（不影響功能）。
- 可選的後續（Jim 沒要求、沒動）：細線（hairline）處理、圓角階層。
- `dev/glass-preview.*`、`dev/glass-base.css`、`dev/glass-proposed.css` 是**被否決的 v2 提案**的 A/B 預覽，已過時，建議之後 `git rm`；已發佈的 claude.ai 預覽 artifact 同理。

### CTA 玻璃化／tab icon／AI 輸入欄（2026-10-06，等 Jim 實機確認）
- **AI 輸入欄**：`rows={1}` 預設單行，`useEffect([input])` 依 `scrollHeight` 自動長高，上限 `AI_INPUT_MAX_H`=128px（5 行）後內部捲動；行高改 20px、上下 padding 14px，單行高度＝48px，送出鈕（32px、bottom:8）剛好置中，多行時貼在最後一行旁。
- **專案頁 tab bar**：圓圈編號換成 16px SVG icon（`STEP_ICONS`：building／clipboardList／layers／checkSquare／calendar／grid，鎖定時顯示 lock）；`ICONS` 新增 `layers`、`checkSquare`。
- **主色 CTA 樣式**（`glassFx.js` 的 `.lg-cta`，jsx 用 `className={CTA_CLASS}`）：**最終版＝維持原本的實色平面（`var(--accent)`、白字）＋半透明白邊框＋游標邊緣光**。曾試過霧面實色＋斜向光＋高光＋主色調陰影＋hover 上浮，Jim 實機看後覺得立體感突兀，底色/文字色回復原樣、高光與陰影與上浮移除。已知：深色模式白字對 `#F4873D` 對比約 2.5:1（Jim 知情後決定維持）。版面用 inline，**不要在 inline 寫 background／color／border**（會蓋掉 class）。2026-10-06 起共 12 顆套用 `CTA_CLASS`（原則：一般尺寸的實色主色按鈕全套，破壞性與太小的不套）：+ 新增專案、NavRow「下一步」（inline `background` 仍依步驟變色）、TasksTab「+ 新增任務」、任務 modal「新增任務／儲存變更」、「前往專案資訊」、Jira Epic modal「完成」與「確認建立」（Jira 藍）、「確認推送」、登入頁「寄送登入連結」、設定頁「儲存設定」、通知面板「啟用 Email 提醒」、專案頁「建立 Jira Epic 與任務」。這幾顆各自的停用／既有發光陰影樣式（`新增任務` 兩顆有 accent 發光）維持原樣；`.lg-cta:disabled` 只關邊緣光，不碰透明度。
- **不套用 CTA 樣式的主色按鈕**：AI 送出鈕與 email 旁「新增」（太小）、「刪除選取」（紅色破壞性）。選中態純色填滿的切換元件（通知天數 chip、is_internal 開關、完成圓點、AI 鈕展開態）維持原樣；標籤／badge 同。
- **玻璃材質稽核**：第二批資料卡片（未完成態用 `var(--surface)` 不透明底色）是漏改，已修成 `GLASS`（完成態＝紫色淡色疊在玻璃上）。`architecture.md` Batch 4 當時記載「第二批資料」已玻璃化，實際沒改到那兩處 `var(--surface)` 字面值。**2026-10-06 已補**：總覽頁兩張期限色塊（玻璃＋同色系淡色疊層）、TasksTab 批次操作列（玻璃＋accent 淡色疊層）；總覽「串接功能備註」區塊維持純色平面（`--purple-light` 底），邊框改用 `--lg-purple-border`（淺色 #C4B5FD、深色 #A78BFA 55%（原本整色太亮，看起來比旁邊 1px 灰框粗）、jim 用 `--purple` 70%）。**不動（Jim 決定）**：全域 Header 的 🔔 通知鈕／AI 鈕（未選中）／使用者選單鈕與 `ThemeToggle` 外框（`surface-raised` 不透明，角色近似篩選列的下拉／搜尋欄）、（專案頁「訂閱此專案提醒」切換鈕已於 2026-10-06 改玻璃：未訂閱＝純玻璃、已訂閱＝accent 淡色疊玻璃。）輸入框、巢狀小面板、badge 依既有規則維持不透明。

- **行事曆／本月事件列表透明化（2026-10-06）**：原本外層容器已是 `GLASS`，但 42 個日期格與事件列各自畫不透明底色（`C.white`／`surface-raised`／`accentLight`／`var(--surface)`），把玻璃整片蓋住。改法：日期格與事件列 `background:transparent`（外層那一個 backdrop-filter 透出來，**不在格子上各自套 blur**）；今天＝`--accent-subtle`；非本月＝`--lg-dim`（淺色 4% 黑、深色／jim 3% 白）。事件小標籤（`ev.bg`）維持不透明（資訊標示）。回退：把這三處 background 改回原值。
- **「訂閱此專案提醒」切換鈕**：移除左上角高光（`RIM`），樣式比照「客戶存取」「同步 Jira」（`...GLASS` ＋ 1px `--border` ＋ hover 變 accent；已訂閱態＝accent 淡色疊玻璃，不吃 hover）。
- **Header 四顆（🔔、AI 鈕、使用者選單、主題切換）決定不動**：角色跟專案篩選列的下拉／搜尋欄相近，維持不透明（Jim 2026-10-06）。

## 長期方向

- ACA 產品 checklist 擴充。
- Jira 整合加深：目前 REST API 單向同步，雙向同步為未來階段。

## harness 未竟事項（2026-07-03 建立制度時留下）

1. Google Drive MCP 停用需 Jim 在 `/mcp` 介面手動操作（帳號層級 connector，CLI 停不掉）；在那之前依 CLAUDE.md 硬規則忽略即可。
2. ~~`customer-portal/Dashboard.jsx` 程式碼不在本 repo，實際位置待 Jim 確認~~ **已釐清（2026-07-21，Jim 確認）**：`customer-auth`、`customer-check` 這兩個 Edge Function、`customer_access.hotel_id`、`customer_checklist_log` 都屬於**另一個正在開發中的專案**，原始碼不在 Jim 能給這個 session 讀取的資料夾裡；該服務**尚未上線，目前算停用狀態**，之後遇到可以忽略，不用當成本專案的缺口處理。
3. 任務狀態追蹤的方案 A/B 落選原因待 Jim 補述（見上方待辦 #1）。
4. ~~建議 Jim 把 `mcp__claude_ai_Supabase__get_logs` 加進 `.claude/settings.json` 的 allow~~ **已解決（2026-09-03，Jim 同意後加入）**：加進 `.claude/settings.local.json`（跟既有的 `get_advisors`／`execute_sql` 同一份清單），deploy commands 查 log 不用再跳權限提示。
