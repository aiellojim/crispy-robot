// 批次刪除的預覽與確認：要刪哪些、相依怎麼重接、哪些任務會沒有前置。確認後才寫入（單一交易）。
import { useState } from "react";
import { createPortal } from "react-dom";
import ModalShell from "./ModalShell.jsx";

const btn = {
  padding: "8px 16px", borderRadius: 8, fontFamily: "inherit", fontSize: 13, cursor: "pointer",
  border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text-mid)",
};
const heading = { fontSize: 12, color: "var(--text-mid)", margin: "14px 0 6px", fontWeight: 500 };
const line = { fontSize: 13, lineHeight: 1.7, color: "var(--text)", overflowWrap: "anywhere" };

export default function BatchDeleteDialog({ plan, nameOf, onConfirm, onClose, useEsc }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(() => { if (!busy) onClose(); }, true);
  const links = [...plan.add, ...plan.update];
  const lagText = (lag) => (lag ? `（延遲 ${lag > 0 ? "+" : ""}${lag} 個工作日）` : "");
  const confirm = async () => {
    setBusy(true); setErr("");
    try { await onConfirm(); } catch (e) { setErr(`${e.message || "刪除失敗"}（沒有任何項目被刪除）`); setBusy(false); }
  };
  return createPortal(
    <div onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 20000, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <ModalShell label="批次刪除" width={560} title={`刪除 ${plan.ids.length} 個項目`}
        footer={(
          <>
            {err && <div style={{ marginBottom: 10, fontSize: 12, color: "var(--red)", lineHeight: 1.6 }}>{err}</div>}
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <span style={{ flex: 1, fontSize: 11, color: "var(--text-subtle)" }}>此操作無法還原。</span>
              <button type="button" disabled={busy} onClick={onClose} style={btn}>取消</button>
              <button type="button" disabled={busy} onClick={confirm}
                style={{ ...btn, background: "var(--red)", border: "1px solid var(--red)", color: "#fff", fontWeight: 500 }}>{busy ? "刪除中…" : "刪除"}</button>
            </div>
          </>
        )}>
        {plan.milestones.length > 0 && (
          <div style={{ padding: "9px 12px", borderRadius: 8, background: "var(--amber-light)", color: "var(--amber)", fontSize: 12, lineHeight: 1.6 }}>
            ⚠ 包含里程碑：{plan.milestones.map((m) => `「${m.name}」`).join("、")}
          </div>
        )}
        <div style={heading}>要刪除的項目</div>
        {plan.removed.map((i) => <div key={i.id} style={line}>{i.kind === "phase" ? "▾ " : i.kind === "milestone" ? "◆ " : "▬ "}{i.name}</div>)}
        {links.length > 0 && (
          <>
            <div style={heading}>前後任務會重接（{links.length} 條）</div>
            {links.map((d) => <div key={`${d.pred}>${d.succ}`} style={line}>{nameOf(d.pred)} → {nameOf(d.succ)}{lagText(d.lag)}</div>)}
          </>
        )}
        {plan.lostPreds.length > 0 && (
          <>
            <div style={heading}>刪除後沒有前置任務（{plan.lostPreds.length} 項）</div>
            {plan.lostPreds.map((id) => <div key={id} style={line}>{nameOf(id)}</div>)}
          </>
        )}
        <div style={{ fontSize: 11, color: "var(--text-subtle)", margin: "14px 0 0", lineHeight: 1.7 }}>保留項目的日期不會自動移動。</div>
      </ModalShell>
    </div>,
    document.body,
  );
}
