// 時程項目的編輯視窗（新增／編輯共用）。
// 儲存、刪除、上下移都由上層（SchedulePage）執行並在失敗時 throw；這裡只負責表單與顯示錯誤。
// 層級：Portal 到 document.body、zIndex 20000（新增／編輯任務彈窗，見 CLAUDE.md 圖層表）；
// 一定要 Portal：外層的毛玻璃（backdrop-filter）會讓 position:fixed 被困在父層裡。
import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { MODAL_SHADOW } from "../glassFx.js";
import { KIND_LABEL, applyKind, applyDateEdit, validateForm, parentOptions } from "./taskModel.js";

const FIELD_H = 38;
const field = {
  width: "100%", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--text)",
  padding: "0 10px", fontSize: 13, lineHeight: "20px", fontFamily: "inherit", boxSizing: "border-box", outline: "none",
  height: FIELD_H, // 所有單行輸入欄（文字、日期、數字、下拉）固定同高；原生 date／number 預設高度不同，不固定會參差
};
const label = { display: "block", fontSize: 12, color: "var(--text-mid)", marginBottom: 5 };
const btn = {
  padding: "8px 16px", borderRadius: 8, fontFamily: "inherit", fontSize: 13, cursor: "pointer",
  border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text-mid)",
};

export default function TaskEditor({
  mode, initial, items, cal, childCount = 0, canMoveUp = false, canMoveDown = false,
  onSave, onDelete, onMove, onClose, useEsc,
}) {
  const [form, setForm] = useState(initial);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false); // 只有按「儲存」時按鈕才顯示「儲存中…」（刪除確認、上下移時不顯示）
  const nameRef = useRef(null);
  const composing = useRef(false);
  const compEnd = useRef(0);
  useEsc(() => { if (!busy) onClose(); }, true);
  useEffect(() => { if (mode === "new") nameRef.current?.focus(); }, [mode]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const editDate = (k, v) => { const r = applyDateEdit(form, k, v, cal); setForm(r.form); setNotice(r.notice); };
  const milestone = form.kind === "milestone";
  const parents = parentOptions(items, form.id || null);
  const uncovered = (form.start || form.end) && !cal.covers(form.start || form.end);

  const run = async (fn) => {
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError(e?.message || String(e)); setBusy(false); return false; }
    setBusy(false); return true;
  };
  const del = async () => {
    setBusy(true); setError("");
    try { const done = await onDelete(); setBusy(false); if (done) onClose(); }
    catch (e) { setError(e?.message || String(e)); setBusy(false); }
  };
  const submit = async () => {
    const msg = validateForm(form);
    if (msg) { setError(msg); return; }
    setSaving(true);
    const ok = await run(() => onSave(form));
    setSaving(false);
    if (ok) onClose();
  };

  return createPortal(
    <div onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 20000, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-label={mode === "new" ? "新增項目" : "編輯項目"}
        style={{ width: "min(560px, 100%)", maxHeight: "92vh", overflowY: "auto", background: "var(--surface)", border: "1px solid var(--border)",
          borderRadius: 14, boxShadow: MODAL_SHADOW, padding: 24, boxSizing: "border-box", color: "var(--text)", fontFamily: "'Noto Sans TC','Inter',sans-serif" }}>
        <h3 style={{ margin: "0 0 18px", fontSize: 17, fontWeight: 500 }}>{mode === "new" ? "新增項目" : "編輯項目"}</h3>

        <div style={{ display: "flex", gap: 6, marginBottom: 16 }} role="group" aria-label="類型">
          {Object.entries(KIND_LABEL).map(([k, text]) => (
            <button key={k} type="button" onClick={() => setForm(applyKind(form, k))}
              style={{ ...btn, padding: "6px 16px", borderRadius: 20, fontSize: 12,
                border: `1px solid ${form.kind === k ? "var(--accent)" : "var(--border)"}`,
                background: form.kind === k ? "var(--accent)" : "var(--surface)",
                color: form.kind === k ? "var(--on-accent)" : "var(--text-mid)" }}>{text}</button>
          ))}
        </div>

        <div style={{ marginBottom: 14 }}>
          <label style={label} htmlFor="te-name">名稱</label>
          <input id="te-name" ref={nameRef} value={form.name} onChange={(e) => set("name", e.target.value)}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={() => { composing.current = false; compEnd.current = Date.now(); }}
            onKeyDown={(e) => {
              // 中文／日文輸入法選字用的 Enter 不能當送出：Chrome 的 isComposing 為 true；
              // Safari 的 compositionend 先於 keydown，isComposing 已是 false，但 keyCode 為 229，且剛結束組字
              if (e.key !== "Enter" || composing.current || e.nativeEvent.isComposing || e.keyCode === 229 || Date.now() - compEnd.current < 80) return;
              submit();
            }}
            placeholder={milestone ? "例如：客戶驗收" : "例如：機台安裝與網路測試"} style={field}/>
        </div>

        <div style={{ marginBottom: 14 }}>
          <label style={label} htmlFor="te-parent">上層項目</label>
          <select id="te-parent" value={form.parentId} onChange={(e) => set("parentId", e.target.value)} style={field}>
            <option value="">（最上層）</option>
            {parents.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>

        {milestone ? (
          <div style={{ marginBottom: 6 }}>
            <label style={label} htmlFor="te-start">日期</label>
            <input id="te-start" type="date" value={form.start} onChange={(e) => editDate("start", e.target.value)} style={{ ...field, maxWidth: 200 }}/>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 110px 1fr", gap: 10, marginBottom: 6 }}>
            <div>
              <label style={label} htmlFor="te-start">起日</label>
              <input id="te-start" type="date" value={form.start} onChange={(e) => editDate("start", e.target.value)} style={field}/>
            </div>
            <div>
              <label style={label} htmlFor="te-dur">工作日數</label>
              <input id="te-dur" type="number" min={1} step={1} value={form.duration} onChange={(e) => editDate("duration", e.target.value)} style={field}/>
            </div>
            <div>
              <label style={label} htmlFor="te-end">終點</label>
              <input id="te-end" type="date" value={form.end} onChange={(e) => editDate("end", e.target.value)} style={field}/>
            </div>
          </div>
        )}
        <div style={{ minHeight: 18, marginBottom: 12, fontSize: 11, lineHeight: 1.6, color: "var(--text-subtle)" }}>
          {form.kind === "phase" && <div>階段的日期可以留空，會依底下的項目自動彙總。</div>}
          {!milestone && form.start && <div>起日與終點都會落在工作日，長度以工作日計（含起訖日）。</div>}
          {notice && <div style={{ color: "var(--amber)" }}>{notice}</div>}
          {uncovered && <div style={{ color: "var(--amber)" }}>這個日期所在的年份沒有假日資料，工作日只排除週末。</div>}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
          <div>
            <label style={label} htmlFor="te-pic">負責人</label>
            <input id="te-pic" value={form.pic} onChange={(e) => set("pic", e.target.value)} placeholder="例如：Jim" style={field}/>
          </div>
          <div>
            <label style={label} htmlFor="te-progress">進度（{form.progress}%）</label>
            <div style={{ display: "flex", alignItems: "center", gap: 10, height: FIELD_H }}>
              <input id="te-progress" type="range" min={0} max={100} step={5} value={form.progress}
                onChange={(e) => set("progress", Number(e.target.value))} style={{ flex: 1, accentColor: "var(--accent)" }}/>
              <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--text-mid)", whiteSpace: "nowrap", cursor: "pointer" }}>
                <input type="checkbox" checked={form.progress >= 100} onChange={(e) => set("progress", e.target.checked ? 100 : 0)} style={{ accentColor: "var(--accent)" }}/>已完成
              </label>
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--text)", cursor: "pointer" }}>
            <input type="checkbox" checked={!form.isInternal} onChange={(e) => set("isInternal", !e.target.checked)} style={{ accentColor: "var(--accent)" }}/>
            客戶可見
          </label>
          <div style={{ fontSize: 11, color: "var(--text-subtle)", marginTop: 3, paddingLeft: 24 }}>勾選後，之後的客戶版輸出會包含此項目；沒勾選就只有內部看得到。</div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <label style={label} htmlFor="te-url">連結</label>
          <input id="te-url" value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="https://" style={field}/>
        </div>
        <div style={{ marginBottom: 18 }}>
          <label style={label} htmlFor="te-desc">備註</label>
          <textarea id="te-desc" rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} style={{ ...field, height: "auto", padding: "8px 10px", resize: "vertical" }}/>
        </div>

        {error && <div style={{ marginBottom: 12, padding: "8px 12px", borderRadius: 8, fontSize: 12, background: "var(--red-light)", color: "var(--red)" }}>{error}</div>}

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {mode === "edit" && (
            <>
              <button type="button" disabled={busy} onClick={del}
                style={{ ...btn, color: "var(--red)", borderColor: "var(--red)" }}>刪除</button>
              <button type="button" disabled={busy || !canMoveUp} onClick={() => run(() => onMove(-1))} title="同一層往上移一格"
                style={{ ...btn, padding: "8px 12px", opacity: canMoveUp ? 1 : 0.4 }}>↑ 上移</button>
              <button type="button" disabled={busy || !canMoveDown} onClick={() => run(() => onMove(1))} title="同一層往下移一格"
                style={{ ...btn, padding: "8px 12px", opacity: canMoveDown ? 1 : 0.4 }}>↓ 下移</button>
              {childCount > 0 && <span style={{ fontSize: 11, color: "var(--text-subtle)" }}>底下有 {childCount} 個項目</span>}
            </>
          )}
          <span style={{ flex: 1 }}/>
          <button type="button" disabled={busy} onClick={onClose} style={btn}>取消</button>
          <button type="button" disabled={busy} onClick={submit}
            style={{ ...btn, background: "var(--accent)", color: "var(--on-accent)", border: "1px solid var(--accent)", fontWeight: 500 }}>
            {saving ? "儲存中…" : "儲存"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
