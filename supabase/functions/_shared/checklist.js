// 飯店專案 checklist 的單一來源（2026-12-11 從 src/hotel-project-dashboard.jsx 搬出）。
// 前端（儀表板）與 Edge Function（send-digest）共用，所以放在 supabase/functions/_shared/，
// 純 JS、無相依。改項目名稱會影響 project_progress 的 JSONB key（key 就是項目文字），改之前先看 docs/lessons.md。

export const BASIC_ITEMS  = ["房型及機台擺放位置圖片","需申請後台權限的 email 帳號","樓層房號表及 WiFi 資訊","機台重啟（Check out）方式","是否需開啟打掃 & 勿擾功能","通話快捷鍵設定 & 分機提供","歡迎畫面背景","歡迎詞填寫","後台服務功能設定 & 送物 / 修繕項目清單"];
export const FAQ_TV_ITEM  = "電視頻道設定（若串接項目不含 IPTV 則不用填寫）";
export const FAQ_ITEMS    = ["飯店基本資訊","飯店內設施","飯店提供之服務","入住規則","備品清單",FAQ_TV_ITEM,"特別推薦美食景點"];
export const ACA_ITEM     = "轉接情境與歡迎詞設定";
// "TMS Pro 設定" 原本是這個陣列的第 10 項，但這個陣列整體只在 hasAva 時才會渲染/計入分母——
// 導致純 TMSP（未選 AVA）的專案永遠看不到、也勾不到這個項目，且 canBatch1 也沒把 hasTmsp 算進去，
// 整個第一批分頁會直接被鎖住。2026-08-17 起改成比照 ACA_ITEM 的獨立 item + 獨立 Card 模式，
// 由 hasTmsp 單獨控制顯示（見 getFlags / canBatch1 / ProjectDetail 內的 TMS Pro Card）。
export const TMSP_ITEM     = "TMS Pro 設定";
export const BATCH2_ITEMS     = ["機台 Showcase 設定","廣告設定","Pop-up QR code 內容設定"];
export const GW_ITEM     = "GuestWeb 內容建置";

/** 依產品／串接決定第一批、第二批各自要勾的項目。applicable = false 代表這個專案沒有該批次。 */
export function batchItems(products = [], integrations = []) {
  const hasAva = products.includes("AVA"), hasAca = products.includes("ACA"), hasGw = products.includes("GW");
  const hasTmsp = products.includes("TMSP"), hasIptv = integrations.includes("IPTV");
  const b1 = [
    ...(hasAva ? BASIC_ITEMS.map((k) => ["basic", k]) : []),
    ...(hasAca ? [["basic", ACA_ITEM]] : []),
    ...(hasTmsp ? [["basic", TMSP_ITEM]] : []),
    ...((hasAva || hasGw) ? FAQ_ITEMS.filter((k) => k !== FAQ_TV_ITEM || hasIptv).map((k) => ["faq", k]) : []),
  ];
  const b2 = [
    ...(hasAva ? BATCH2_ITEMS.map((k) => ["batch2", k]) : []),
    ...(hasGw ? [["batch2", GW_ITEM]] : []),
  ];
  return { batch1: b1, batch2: b2 };
}

/**
 * 第一批／第二批是否完成。checked = { basic, faq, batch2 }，各是 project_progress 的 *_checked JSONB。
 * @returns {{ batch1: {applicable:boolean, done:boolean, missing:string[]}, batch2: {...} }}
 */
export function batchStatus(products, integrations, checked = {}) {
  const { batch1, batch2 } = batchItems(products ?? [], integrations ?? []);
  const st = (list) => {
    const missing = list.filter(([g, k]) => !(checked[g] ?? {})[k]).map(([, k]) => k);
    return { applicable: list.length > 0, done: missing.length === 0, missing };
  };
  return { batch1: st(batch1), batch2: st(batch2) };
}
