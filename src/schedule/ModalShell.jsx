// 時程分頁的置中彈出視窗外殼（編輯視窗、匯出視窗共用）。
// 標題與底部按鈕列固定，只有中間內容區捲動：視窗不夠高時按鈕不會被捲出畫面，
// 捲軸也落在內容區內側（離圓角與邊框有一段距離），不會貼著視窗邊緣。
// 外層遮罩（點空白處關閉、zIndex）由使用的元件自己處理。
import { MODAL_SHADOW } from "../glassFx.js";

export default function ModalShell({ label, width, title, footer, children }) {
  return (
    <div role="dialog" aria-label={label}
      style={{ width: `min(${width}px, 100%)`, maxHeight: "92vh", display: "flex", flexDirection: "column", overflow: "hidden",
        background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, boxShadow: MODAL_SHADOW,
        boxSizing: "border-box", color: "var(--text)", fontFamily: "'Noto Sans TC','Inter',sans-serif" }}>
      <h3 style={{ margin: 0, padding: "22px 24px 14px", fontSize: 17, fontWeight: 500, flexShrink: 0 }}>{title}</h3>
      {/* 右側：margin 6 + 捲軸槽（固定保留，內容寬度不會因有無捲軸跳動）+ padding 13，使內容左右留白一致（24） */}
      <div style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", scrollbarGutter: "stable", margin: "0 6px 0 0", padding: "4px 13px 8px 24px" }}>
        {children}
      </div>
      <div style={{ flexShrink: 0, padding: "14px 24px 18px", borderTop: "1px solid var(--border)" }}>{footer}</div>
    </div>
  );
}
