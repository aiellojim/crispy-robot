# 飯店表單欄位驗證規則清單（草稿）

> 2026-12-11 Jim 與 Machu 討論定案：「表單欄位自動檢查」跟著表單權限改造（`docs/todo.md` #6，RLS 方案 B）一起做，
> 但規則清單先整理好，動工時直接套用。這份是**規則清單，不是實作**；目前四個表單都還沒有照這份做檢查。
>
> 這份草稿只根據 hotel-dashboard repo 裡找得到的資訊寫成。表單本身（AVA basic settings、AVA UI settings、
> ACA basic settings、SiteChat settings）在各自的 repo，這次沒有讀到它們的欄位定義，所以第 3 節每張表的欄位
> 還要對照表單程式碼與資料庫補齊；標「待補」的地方就是還沒確認的。

## 1. 什麼時候檢查、檢查失敗怎麼辦

- **前端（表單）**：欄位失焦時檢查，錯誤訊息顯示在欄位下方，跟著表單 UI 語言切換（EN／中／日，見 `docs/aiello-forms-spec.md` 第 2 節）。
  不擋自動存檔：格式錯誤的欄位**不送出**，其他欄位照常存；header 的存檔狀態顯示「有 N 個欄位需要修正」。
- **按「提交 / 更新」時**：必填欄位全部檢查一次，有缺就停在確認 modal 前，列出缺的欄位並可點擊跳過去。
- **資料庫端**：只放「錯了會讓系統壞掉」的規則（型別、列舉值、長度上限、外鍵），用 `check` constraint；
  格式偏好類（電話寫法、網址是否 https）只放前端，避免舊資料因新 constraint 寫不進去。
- 方案 B 動工時，anon 只能寫自己 `project_id` 的列；驗證規則和權限一起上，避免同一批表單改兩次。

## 2. 共用規則（所有表單、所有欄位類型）

| 類型 | 規則 | 錯誤訊息（中） |
|---|---|---|
| 必填文字 | 去掉前後空白後不能是空字串 | 這個欄位必填 |
| 一般文字 | 上限 500 字；說明類長文字上限 2,000 字 | 最多 N 個字 |
| Email | 符合 `名稱@網域.頂級網域`，不允許空白；多個信箱用逗號分隔時逐一檢查 | Email 格式不正確 |
| 電話／分機 | 只允許數字、`+`、`-`、空白、括號、`#`；分機欄位只允許數字 | 只能填數字與 + - ( ) # |
| 網址 | 必須以 `https://` 開頭（`http://` 給警告不擋） | 網址要以 https:// 開頭 |
| 時間 | `HH:MM`，24 小時制；有起訖時，訖不能早於起（跨午夜的營業時間要另外標註） | 結束時間不能早於開始時間 |
| 日期 | `YYYY-MM-DD`；不可早於今天的欄位另外標註 | 日期格式不正確 |
| 數量 | 整數、0 以上；房號、樓層等允許英數字，不當成數字檢查 | 請填 0 以上的整數 |
| 下拉選單 | 值必須在選項清單內（資料庫用 check constraint 或對照表） | 請從清單選擇 |
| 圖片 | jpg／png／webp，單檔 5 MB 以內；建議尺寸依各表單畫面標示 | 檔案格式或大小不符 |
| 重複列 | 同一專案內，作為識別的欄位（房號、房型名稱、按鈕名稱）不可重複 | 這個名稱已經用過 |
| 多語言欄位 | 至少要填飯店選的主要語言；其他語言可空 | 請至少填寫主要語言 |

## 3. 各表單、各表的欄位（待補）

依 `docs/rls-baseline-2026-10-21.md` 第 2 節的表與表單對應整理。每張表要補：欄位、型別、必填、適用第 2 節哪一條、特殊規則。

### AVA basic settings
| 表 | 已知 | 待補 |
|---|---|---|
| `projects`（表單只寫 4 個欄位） | 只寫 `integration_notes`、`integrations`、`languages`、`music` | `integrations`／`languages` 的允許值清單 |
| `hotel_form_config` | — | 全部 |
| `hotel_team_members`、`aiello_team_members` | 聯絡人類：適用 Email、電話規則 | 哪些欄位必填 |
| `room_types`、`room_type_images` | 房型名稱同專案不可重複；圖片規則 | 欄位清單 |
| `floor_wifi_rooms` | Wi-Fi 名稱／密碼長度上限 | 欄位清單 |
| `phone_buttons` | 分機只允許數字；按鈕名稱同專案不可重複 | 欄位清單 |
| `welcome_messages`、`reference_documents`、`pending_confirmation_items` | 多語言、長文字上限 | 欄位清單 |
| `tmsp_room_rows`、`tmsp_space_rows` | 房號同專案不可重複；數量不可超過專案的 TMS Pro 上限（`tmsp_max_spaces`） | 欄位清單 |

### AVA UI settings
| 表 | 已知 | 待補 |
|---|---|---|
| `showcase_sections`、`showcase_cards` | 多語言標題、圖片規則、連結用網址規則 | 欄位清單 |
| `ad_settings`、`qr_popups` | 圖片與網址規則；QR code 連結必須 https | 欄位清單 |

### ACA basic settings
| 表 | 已知 | 待補 |
|---|---|---|
| `aca_welcome_messages`、`aca_faq_documents` | 多語言、長文字上限 | 欄位清單 |
| `aca_transfer_departments`、`aca_transfer_scenarios` | 轉接分機只允許數字；部門名稱同專案不可重複 | 欄位清單 |

### SiteChat settings
| 表 | 已知 | 待補 |
|---|---|---|
| `sitechat_settings`、`sitechat_faq_cards` | 多語言、網址規則 | 欄位清單 |

### 三個表單共用
| 表 | 已知 | 待補 |
|---|---|---|
| `web_portal_users` | 帳號信箱適用 Email 規則；同專案不可重複 | 角色允許值 |

## 4. 動工順序建議

1. 先在表單 repo 補齊第 3 節，Jim 確認。
2. 跟 RLS 方案 B 同一階段（`docs/rls-baseline-2026-10-21.md` 的階段 1／2／3）一起上：前端檢查先上，資料庫 constraint 在確認既有資料都符合後才加（先跑查詢找出不符合的列）。
