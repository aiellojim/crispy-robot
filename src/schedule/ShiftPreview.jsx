// 順延預覽：改了前置項目的日期後，列出哪些後續項目會被往後推、新日期是什麼，確認後才寫入（Phase 2b）。
// 三個結果：'all' 一併順延、'only' 只改這一項（後續維持原樣，相依會標紅）、'cancel' 不修改。
// 資料怎麼算見 cascade.js；寫入由 SchedulePage 以單一 RPC 完成。
import { createPortal } from "react-dom";
import ModalShell from "./ModalShell.jsx";

const btn = {
  padding: "8px 16px", borderRadius: 8, fontFamily: "inherit", fontSize: 13, cursor: "pointer",
  border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text-mid)",
};
const primary = { ...btn, background: "var(--accent)", color: "var(--on-accent)", border: "1px solid var(--accent)", fontWeight: 500 };
const mono = "'DM Mono',monospace";

/**
 * @param {object} p
 * @param {string} p.heading        標題
 * @param {string} p.summary        一句話說明（使用者做了什麼）
 * @param {Array}  p.moves          planCascade 的 moves
 * @param {Array}  p.keptDone       planCascade 的 keptDone（已完成、不移動）
 * @param {boolean} p.allowOnly     是否提供「只改這一項」（修正既有違反時不需要）
 * @param {string} p.onlyLabel      「只改…」按鈕文字
 * @param {string} p.cancelLabel    取消按鈕文字
 * @param {(iso:string)=>string} p.fmt 日期顯示
 * @param {(r:'all'|'only'|'cancel')=>void} p.onChoose
 */
export default function ShiftPreview({ heading, summary, moves, keptDone, allowOnly, onlyLabel, cancelLabel, fmt, onChoose, useEsc }) {
  useEsc(() => onChoose("cancel"), true);
  const range = (o) => (o.start === o.end ? fmt(o.start) : `${fmt(o.start)}–${fmt(o.end)}`);
  return createPortal(
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onChoose("cancel"); }}
      style={{ position: "fixed", inset: 0, zIndex: 20400, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <ModalShell label={heading} width={620} title={heading}
        footer={(
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ flex: 1 }}/>
            <button type="button" onClick={() => onChoose("cancel")} style={btn}>{cancelLabel}</button>
            {allowOnly && <button type="button" onClick={() => onChoose("only")} style={btn}>{onlyLabel}</button>}
            <button type="button" autoFocus onClick={() => onChoose("all")} style={primary}>一併順延 {moves.length} 項</button>
          </div>
        )}>
        <p style={{ margin: "0 0 12px", fontSize: 13, lineHeight: 1.7, color: "var(--text-mid)" }}>{summary}</p>
        <div role="table" aria-label="順延預覽" style={{ border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden" }}>
          {moves.map((m, i) => (
            <div role="row" key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", fontSize: 13, borderTop: i ? "1px solid var(--border)" : "none" }}>
              <span role="cell" style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--text)" }} title={m.name}>{m.name}</span>
              <span role="cell" style={{ flexShrink: 0, fontFamily: mono, fontSize: 12, color: "var(--text-subtle)" }}>{range(m.from)}</span>
              <span aria-hidden style={{ flexShrink: 0, color: "var(--text-subtle)" }}>→</span>
              <span role="cell" style={{ flexShrink: 0, fontFamily: mono, fontSize: 12, color: "var(--text)" }}>{range(m.to)}</span>
              <span role="cell" style={{ flexShrink: 0, width: 62, textAlign: "right", fontSize: 12, color: "var(--accent-text)" }}>+{m.shiftWd} 工作日</span>
            </div>
          ))}
        </div>
        {keptDone.length > 0 && (
          <p style={{ margin: "12px 0 0", fontSize: 12, lineHeight: 1.7, color: "var(--text-subtle)" }}>
            已完成的項目不會移動：{keptDone.map((k) => `「${k.name}」`).join("、")}（日期仍早於前置，箭頭會維持紅色）。
          </p>
        )}
        <p style={{ margin: "12px 0 0", fontSize: 12, lineHeight: 1.7, color: "var(--text-subtle)" }}>
          只會把早於前置完成日的後續項目往後推，工作日長度不變；前置提早或縮短時，後續不會被拉前。
        </p>
      </ModalShell>
    </div>,
    document.body,
  );
}
