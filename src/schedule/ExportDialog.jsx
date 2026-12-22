// 客戶版匯出視窗：預覽第一頁，並提供 PDF（A4 橫向）與 PNG 下載。版面規則見 exportSvg.js。
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ModalShell from "./ModalShell.jsx";
import { buildExport, selectCustomerItems } from "./exportSvg.js";
import { downloadPngs, downloadPdf, svgDataUrl, safeName } from "./exportFile.js";

const btn = {
  padding: "8px 16px", borderRadius: 8, fontFamily: "inherit", fontSize: 13, cursor: "pointer",
  border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text-mid)",
};
const primary = { ...btn, background: "var(--accent)", color: "var(--on-accent)", border: "1px solid var(--accent)", fontWeight: 500 };

export default function ExportDialog({ hotelName, items, deps, cal, today, onClose, useEsc }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const title = `${(hotelName || "").trim() || "（未命名）"} Project Timeline`;
  useEsc(() => { if (!busy) onClose(); }, true);

  const result = useMemo(() => buildExport({ title, items, deps, cal, generatedOn: today }), [title, items, deps, cal, today]);
  const visibleCount = useMemo(() => selectCustomerItems(items).filter((i) => !i.isInternal).length, [items]);
  const hiddenCount = items.filter((i) => i.isInternal).length;

  const doPng = async () => {
    setBusy(true); setErr("");
    try { await downloadPngs(result.pages, title); } catch (e) { setErr(e.message || "匯出失敗"); }
    setBusy(false);
  };
  const doPdf = async () => {
    setBusy(true); setErr("");
    try { await downloadPdf(result.pages, title); } catch (e) { setErr(e.message || "匯出失敗"); }
    setBusy(false);
  };

  return createPortal(
    <div onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 20000, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <ModalShell label="匯出客戶版時程" width={860} title="匯出客戶版時程"
        footer={(
          <>
              {err && <div style={{ marginBottom: 10, fontSize: 12, color: "var(--red)" }}>{err}</div>}
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span style={{ flex: 1 }}/>
                <button type="button" disabled={busy} onClick={onClose} style={btn}>關閉</button>
                {!result.empty && (
                  <>
                    <button type="button" disabled={busy} onClick={doPng} style={btn} title={`${safeName(title)}.png`}>
                      {busy ? "產生中…" : `下載 PNG${result.pageCount > 1 ? `（${result.pageCount} 張）` : ""}`}
                    </button>
                    <button type="button" disabled={busy} onClick={doPdf} style={primary}>{busy ? "產生中…" : "匯出 PDF"}</button>
                  </>
                )}
              </div>
          </>
        )}>
        <p style={{ margin: "0 0 14px", fontSize: 12, lineHeight: 1.7, color: "var(--text-mid)" }}>
          只包含勾了「客戶可見」的項目（{visibleCount} 筆）；內部項目（{hiddenCount} 筆）、備註與負責人不會出現。
          專案資訊的上線日、批次期限不在時程項目裡，要讓客戶看到請建成里程碑並勾「客戶可見」。
          相依箭頭只畫前置與後續都在匯出內的項目，一律用灰色，不標紅{result.arrowSkipped > 0 ? `；有 ${result.arrowSkipped} 條相依跨頁，畫不出來` : ""}。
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
              A4 橫向 · {result.rowCount} 列 · {result.pageCount} 頁{result.pageCount > 1 ? "（預覽為第 1 頁）" : ""}
              ；PDF 直接下載（頁面為圖片，文字無法選取）。
            </div>
          </>
        )}
      </ModalShell>
    </div>,
    document.body,
  );
}
