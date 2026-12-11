// 手動重存基準線：一定要寫理由（例如「客戶延後上線一個月，重新談定時程」），存了就不能改。
import { useState } from "react";
import { createPortal } from "react-dom";
import ModalShell from "./ModalShell.jsx";
import { useIme } from "../ime.js";

const btn = {
  padding: "8px 16px", borderRadius: 8, fontFamily: "inherit", fontSize: 13, cursor: "pointer",
  border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text-mid)",
};
const primary = { ...btn, background: "var(--accent)", color: "var(--on-accent)", border: "1px solid var(--accent)", fontWeight: 500 };

export default function BaselineDialog({ latest, fmtTime, onSave, onClose, useEsc }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ime = useIme();
  useEsc(() => { if (!busy) onClose(); }, true);
  const ok = reason.trim().length > 0 && !busy;

  const save = async () => {
    if (!ok) return;
    setBusy(true); setErr("");
    try { await onSave(reason.trim()); } catch (e) { setErr(e.message || "儲存失敗"); setBusy(false); }
  };

  return createPortal(
    <div onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 20000, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <ModalShell label="重存基準線" width={480} title="重存基準線"
        footer={(
          <>
            {err && <div style={{ marginBottom: 10, fontSize: 12, color: "var(--red)" }}>{err}</div>}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button type="button" disabled={busy} onClick={onClose} style={btn}>取消</button>
              <button type="button" disabled={!ok} onClick={save} style={{ ...primary, opacity: ok ? 1 : 0.5, cursor: ok ? "pointer" : "default" }}>
                {busy ? "儲存中…" : "存成新的基準線"}
              </button>
            </div>
          </>
        )}>
        <p style={{ margin: "0 0 12px", fontSize: 13, lineHeight: 1.7, color: "var(--text-mid)" }}>
          把目前的時程存成新的計畫基準，之後的「實際 vs 計畫」會以這份為準。舊的基準線會保留，不會被覆蓋。
          {latest && <><br/>目前的基準線：{fmtTime(latest.created_at)}（{latest.kind === "auto" ? "套用範本時自動存" : latest.reason}）</>}
        </p>
        <label htmlFor="bl-reason" style={{ display: "block", fontSize: 12, color: "var(--text-mid)", marginBottom: 6 }}>理由（必填）</label>
        <textarea id="bl-reason" rows={3} value={reason} {...ime.props} onChange={(e) => setReason(e.target.value)}
          placeholder="例如：飯店延後上線一個月，和客戶重新確認時程"
          style={{ width: "100%", boxSizing: "border-box", padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)",
            background: "var(--surface)", color: "var(--text)", fontFamily: "inherit", fontSize: 13, resize: "vertical" }}/>
      </ModalShell>
    </div>,
    document.body,
  );
}
