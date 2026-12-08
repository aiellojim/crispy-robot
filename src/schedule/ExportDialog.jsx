// 客戶版匯出視窗：預覽第一頁，並提供 PDF（列印）與 PNG 下載。版面規則見 exportSvg.js。
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { MODAL_SHADOW } from "../glassFx.js";
import { buildExport, selectCustomerItems } from "./exportSvg.js";
import { downloadPngs, printPdf, svgDataUrl, safeName } from "./exportFile.js";

const btn = {
  padding: "8px 16px", borderRadius: 8, fontFamily: "inherit", fontSize: 13, cursor: "pointer",
  border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text-mid)",
};
const primary = { ...btn, background: "var(--accent)", color: "var(--on-accent)", border: "1px solid var(--accent)", fontWeight: 500 };

export default function ExportDialog({ hotelName, items, cal, today, onClose, useEsc }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const title = `${(hotelName || "").trim() || "（未命名）"} project timeline`;
  useEsc(() => { if (!busy) onClose(); }, true);

  const result = useMemo(() => buildExport({ title, items, cal, generatedOn: today }), [title, items, cal, today]);
  const visibleCount = useMemo(() => selectCustomerItems(items).filter((i) => !i.isInternal).length, [items]);
  const hiddenCount = items.filter((i) => i.isInternal).length;

  const doPng = async () => {
    setBusy(true); setErr("");
    try { await downloadPngs(result.pages, title); } catch (e) { setErr(e.message || "匯出失敗"); }
    setBusy(false);
  };
  const doPdf = () => { setErr(""); try { printPdf(result.pages, title); } catch (e) { setErr(e.message || "匯出失敗"); } };

  return createPortal(
    <div onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 20000, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-label="匯出客戶版時程"
        style={{ width: "min(860px, 100%)", maxHeight: "92vh", overflowY: "auto", background: "var(--surface)", border: "1px solid var(--border)",
          borderRadius: 14, boxShadow: MODAL_SHADOW, padding: 24, boxSizing: "border-box", color: "var(--text)", fontFamily: "'Noto Sans TC','Inter',sans-serif" }}>
        <h3 style={{ margin: "0 0 6px", fontSize: 17, fontWeight: 500 }}>匯出客戶版時程</h3>
        <p style={{ margin: "0 0 16px", fontSize: 12, lineHeight: 1.7, color: "var(--text-mid)" }}>
          只包含勾了「客戶可見」的項目（{visibleCount} 筆）；內部項目（{hiddenCount} 筆）、備註與負責人不會出現。
          專案資訊的上線日、批次期限不在時程項目裡，要讓客戶看到請建成里程碑並勾「客戶可見」。
        </p>

        {result.empty ? (
          <div style={{ padding: "36px 12px", textAlign: "center", fontSize: 13, lineHeight: 1.8, color: "var(--text-mid)", border: "1px dashed var(--border)", borderRadius: 10 }}>
            目前沒有客戶可見的項目。<br/>在項目的編輯視窗勾選「客戶可見」後再匯出。
          </div>
        ) : (
          <>
            <div style={{ border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden", background: "#fff" }}>
              <img alt="匯出預覽" src={svgDataUrl(result.pages[0])} style={{ display: "block", width: "100%", height: "auto" }}/>
            </div>
            <div style={{ margin: "8px 0 0", fontSize: 11, color: "var(--text-subtle)" }}>
              A3 橫向 · {result.rowCount} 列 · {result.pageCount} 頁{result.pageCount > 1 ? "（預覽為第 1 頁）" : ""}
              ；PDF 會開啟列印視窗，請選「另存為 PDF」，紙張 A3、邊界「無」。
            </div>
          </>
        )}

        {err && <div style={{ marginTop: 10, fontSize: 12, color: "var(--red)" }}>{err}</div>}
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 18 }}>
          <span style={{ flex: 1 }}/>
          <button type="button" disabled={busy} onClick={onClose} style={btn}>關閉</button>
          {!result.empty && (
            <>
              <button type="button" disabled={busy} onClick={doPng} style={btn} title={`${safeName(title)}.png`}>
                {busy ? "產生中…" : `下載 PNG${result.pageCount > 1 ? `（${result.pageCount} 張）` : ""}`}
              </button>
              <button type="button" disabled={busy} onClick={doPdf} style={primary}>匯出 PDF</button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
