// 套用標準範本視窗（Phase 3b）：選模組 → 選排程方式（正推／倒推）→ 預覽 → 一次寫入。
// 空專案直接建立；已有項目的專案則「附加」在最上層既有項目之後（需另外勾選確認），既有項目與日期完全不動。
// 計算見 template.js、寫入內容見 templateApply.js；寫入是單一交易（RPC），失敗時資料庫不會留下半套。
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ModalShell from "./ModalShell.jsx";
import { planTemplate } from "./template.js";
import {
  applicableTemplates, applyTemplate, buildApplyPayload, duplicateStageNames, selectableModules, selectionFromInfo,
} from "./templateApply.js";

const FIELD_H = 38;
const field = {
  width: "100%", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--text)",
  padding: "0 10px", fontSize: 13, lineHeight: "20px", fontFamily: "inherit", boxSizing: "border-box", outline: "none", height: FIELD_H,
};
const label = { display: "block", fontSize: 12, color: "var(--text-mid)", marginBottom: 5 };
const btn = {
  padding: "8px 16px", borderRadius: 8, fontFamily: "inherit", fontSize: 13, cursor: "pointer",
  border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text-mid)",
};
const primary = { ...btn, background: "var(--accent)", color: "var(--on-accent)", border: "1px solid var(--accent)", fontWeight: 500 };
const mono = "'DM Mono',monospace";
const isIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const note = { fontSize: 11, color: "var(--text-subtle)", lineHeight: 1.7 };

export default function TemplateDialog({ templates, db, projectId, info, items, cal, today, fmt, onApplied, onClose, useEsc }) {
  const modules = useMemo(() => selectableModules(templates), [templates]);
  const initial = useMemo(() => {
    const s = selectionFromInfo(info);
    return {
      products: modules.products.filter((p) => s.products.some((x) => String(x).toUpperCase() === p)),
      integrations: modules.integrations.filter((p) => s.integrations.some((x) => String(x).toUpperCase() === p)),
    };
  }, [info, modules]);
  const [sel, setSel] = useState(initial);
  const [mode, setMode] = useState(isIso(info?.launchDate) && !items.length ? "backward" : "forward");
  const [kickoff, setKickoff] = useState(today);
  const [goLive, setGoLive] = useState(isIso(info?.launchDate) ? info.launchDate : "");
  const [okAppend, setOkAppend] = useState(false);
  const [okLate, setOkLate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const idsRef = useRef(new Map()); // 計畫列 key → uuid：第一次寫入時產生，重試沿用
  useEsc(() => { if (!busy) onClose(); }, true);

  const append = items.length > 0;
  const applicable = useMemo(() => applicableTemplates(templates, sel), [templates, sel]);
  const toggle = (kind, code) => { setOkLate(false); setSel((s) => ({ ...s, [kind]: s[kind].includes(code) ? s[kind].filter((c) => c !== code) : [...s[kind], code] })); };

  const dateOk = mode === "forward" ? isIso(kickoff) : isIso(goLive);
  const result = useMemo(() => {
    if (!applicable.length || !dateOk) return { plan: null, error: "" };
    try {
      return { plan: planTemplate({ templates: applicable, selection: sel, mode, kickoff, goLive, notBefore: today, cal }), error: "" };
    } catch (e) {
      return { plan: null, error: e.message || String(e) };
    }
  }, [applicable, sel, mode, kickoff, goLive, today, cal, dateOk]);
  const { plan } = result;

  const infeasible = plan?.feasibility && !plan.feasibility.ok;
  const dupStages = useMemo(() => (plan && append ? duplicateStageNames(plan.stages, items) : []), [plan, append, items]);
  const warnings = plan ? plan.warnings.map((w) => w.message) : [];
  const canApply = !!plan && !busy && (!append || okAppend) && (!infeasible || okLate);

  // 預覽：依階段分組
  const groups = useMemo(() => {
    if (!plan) return [];
    return plan.rows.filter((r) => r.kind === "phase").map((st) => ({
      st, rows: plan.rows.filter((r) => r.parentKey === st.key),
    }));
  }, [plan]);
  const range = (r) => (!r.start ? "" : r.start === r.end ? fmt(r.start) : `${fmt(r.start)}–${fmt(r.end)}`);
  const start = plan ? (mode === "forward" ? plan.schedule.kickoff : plan.schedule.latestKickoff) : "";
  const finish = plan ? (mode === "forward" ? plan.schedule.finish : plan.schedule.goLive) : "";

  const doApply = async () => {
    if (!plan) return;
    setBusy(true); setErr("");
    try {
      for (const r of plan.rows) if (!idsRef.current.has(r.key)) idsRef.current.set(r.key, crypto.randomUUID());
      const payload = buildApplyPayload({ plan, projectId, ids: idsRef.current, existing: items });
      const res = await applyTemplate(db, projectId, payload);
      onApplied({ ...res, mode: payload.mode, stageCount: payload.stageCount, itemCount: payload.itemCount, depCount: payload.deps.length,
        templates: templates.map((t) => ({ id: t.id, version: t.version })) });
    } catch (e) {
      setErr(`${e.message || "套用失敗"}（這次沒有寫入任何項目；若畫面上其實已出現新項目，請重新整理頁面確認）`);
      setBusy(false);
    }
  };

  const chip = (checked, text, onChange) => (
    <label key={text} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--text)", cursor: "pointer", marginRight: 16 }}>
      <input type="checkbox" checked={checked} onChange={onChange} style={{ accentColor: "var(--accent)" }}/>{text}
    </label>
  );

  return createPortal(
    <div onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 20000, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <ModalShell label="套用標準範本" width={760} title="套用標準範本"
        footer={(
          <>
            {err && <div style={{ marginBottom: 10, fontSize: 12, color: "var(--red)", lineHeight: 1.6 }}>{err}</div>}
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <span style={{ flex: 1, ...note }}>
                {plan ? `將建立 ${plan.rows.filter((r) => r.kind === "phase").length} 個階段、${plan.items.length} 個項目、${plan.deps.length} 條相依` : ""}
              </span>
              <button type="button" disabled={busy} onClick={onClose} style={btn}>取消</button>
              <button type="button" disabled={!canApply} onClick={doApply}
                style={{ ...primary, opacity: canApply ? 1 : 0.5, cursor: canApply ? "pointer" : "default" }}>
                {busy ? "寫入中…" : append ? "附加到時程" : "建立時程"}
              </button>
            </div>
          </>
        )}>
        <div style={{ marginBottom: 16 }}>
          <span style={label}>要納入的模組（核心項目一律納入）</span>
          <div style={{ display: "flex", flexWrap: "wrap", rowGap: 6 }}>
            {modules.products.map((p) => chip(sel.products.includes(p), `產品 ${p}`, () => toggle("products", p)))}
            {modules.integrations.map((p) => chip(sel.integrations.includes(p), `串接 ${p}`, () => toggle("integrations", p)))}
          </div>
          <div style={{ ...note, marginTop: 4 }}>預設帶入專案資訊勾選的產品與串接；這裡的調整只影響這次套用，不會改專案資訊。</div>
        </div>

        {!applicable.length ? (
          <div style={{ padding: "28px 12px", textAlign: "center", fontSize: 13, lineHeight: 1.8, color: "var(--text-mid)", border: "1px dashed var(--border)", borderRadius: 10 }}>
            目前沒有適用的範本。現有範本涵蓋的產品：{modules.products.join("、")}。<br/>請在上面勾選產品，或先到專案資訊選擇產品。
          </div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 14 }}>
              <div style={{ minWidth: 0 }}>
                <span style={label}>排程方式</span>
                <div style={{ display: "flex", gap: 6 }} role="group" aria-label="排程方式">
                  {[["forward", "從 Kick-off 往後排"], ["backward", "從上線日往前排"]].map(([k, t]) => (
                    <button key={k} type="button" onClick={() => setMode(k)}
                      style={{ padding: "0 16px", height: FIELD_H, borderRadius: 8, fontFamily: "inherit", fontSize: 13, cursor: "pointer",
                        border: `1px solid ${mode === k ? "var(--accent)" : "var(--border)"}`,
                        background: mode === k ? "var(--accent)" : "var(--surface)", color: mode === k ? "var(--on-accent)" : "var(--text-mid)" }}>{t}</button>
                  ))}
                </div>
              </div>
              <div style={{ width: 170 }}>
                {mode === "forward" ? (
                  <><label style={label} htmlFor="tpl-date">Kick-off 日</label>
                    <input id="tpl-date" type="date" value={kickoff} onChange={(e) => { setKickoff(e.target.value); setOkLate(false); }} style={field}/></>
                ) : (
                  <><label style={label} htmlFor="tpl-date">上線日</label>
                    <input id="tpl-date" type="date" value={goLive} onChange={(e) => { setGoLive(e.target.value); setOkLate(false); }} style={field}/></>
                )}
              </div>
            </div>
            <div style={{ ...note, marginBottom: 14 }}>
              {mode === "forward"
                ? "從 Kick-off 日起算，每個項目排在前置完成後的最早日期，算出最早可上線日。"
                : "從上線日往回推，算出最晚要在哪天 Kick-off，並與今天比較是否來得及。"}
              {" "}工作日依這個專案的工作日曆（含地區假日與自訂休息日）；之後每個項目都可以再個別調整。
            </div>

            {result.error && <div style={{ marginBottom: 12, fontSize: 12, color: "var(--red)", lineHeight: 1.6 }}>{result.error}</div>}

            {plan && (
              <>
                <div style={{ display: "flex", gap: 24, flexWrap: "wrap", padding: "10px 14px", border: "1px solid var(--border)", borderRadius: 10, marginBottom: 12, fontSize: 13 }}>
                  <div><div style={label}>{mode === "forward" ? "Kick-off" : "最晚 Kick-off"}</div><span style={{ fontFamily: mono }}>{start}</span></div>
                  <div><div style={label}>{mode === "forward" ? "最早可上線" : "上線日"}</div><span style={{ fontFamily: mono }}>{finish}</span></div>
                  <div><div style={label}>{mode === "forward" ? "全程工作日" : "需要工作日"}</div>
                    <span style={{ fontFamily: mono }}>{mode === "forward" ? plan.schedule.totalWd : plan.feasibility.requiredWd}</span></div>
                  {mode === "backward" && (
                    <div><div style={label}>今天起可用</div><span style={{ fontFamily: mono }}>{plan.feasibility.availableWd}</span></div>
                  )}
                </div>

                {infeasible && (
                  <div style={{ marginBottom: 12, padding: "10px 14px", borderRadius: 10, border: "1px solid var(--red)", fontSize: 12, lineHeight: 1.7, color: "var(--text)" }}>
                    <strong style={{ color: "var(--red)" }}>時間不夠：</strong>
                    最晚要在 {plan.schedule.latestKickoff} Kick-off，比今天（{today}）早，差 {plan.feasibility.shortfallWd} 個工作日。
                    可以改晚上線日，或勾選下面的確認後照樣建立（起點會落在過去）。
                    <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, cursor: "pointer" }}>
                      <input type="checkbox" checked={okLate} onChange={(e) => setOkLate(e.target.checked)} style={{ accentColor: "var(--accent)" }}/>
                      我知道起點會早於今天，仍要建立
                    </label>
                  </div>
                )}

                {append && (
                  <div style={{ marginBottom: 12, padding: "10px 14px", borderRadius: 10, border: "1px solid var(--border)", fontSize: 12, lineHeight: 1.7, color: "var(--text-mid)" }}>
                    這個專案已經有 {items.length} 個項目。範本會<strong style={{ color: "var(--text)" }}>附加在最後</strong>，既有項目與日期都不會動；
                    新項目的相依只接在新項目之間，不會連到既有項目。
                    {dupStages.length > 0 && <> 注意：已有同名階段（{dupStages.join("、")}），套用後會出現重複的階段名稱。</>}
                    <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, cursor: "pointer", color: "var(--text)" }}>
                      <input type="checkbox" checked={okAppend} onChange={(e) => setOkAppend(e.target.checked)} style={{ accentColor: "var(--accent)" }}/>
                      確認附加到現有時程
                    </label>
                  </div>
                )}

                {warnings.length > 0 && (
                  <ul style={{ margin: "0 0 12px", paddingLeft: 18, fontSize: 12, lineHeight: 1.7, color: "var(--text-mid)" }}>
                    {warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                )}

                <div style={{ border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden" }}>
                  {groups.map(({ st, rows }, gi) => (
                    <div key={st.key} style={{ borderTop: gi ? "1px solid var(--border)" : "none" }}>
                      <div style={{ padding: "8px 14px", fontSize: 13, fontWeight: 500, background: "var(--bg)", display: "flex", gap: 8, alignItems: "baseline" }}>
                        {st.name}
                        {st.isInternal && <span style={{ ...note, fontWeight: 400 }}>內部</span>}
                      </div>
                      {rows.map((r) => (
                        <div key={r.key} style={{ display: "flex", gap: 10, alignItems: "baseline", padding: "5px 14px 5px 28px", fontSize: 12 }}>
                          <span style={{ flex: 1, minWidth: 0, color: "var(--text)", overflowWrap: "anywhere" }}>
                            {r.kind === "milestone" ? "◆ " : ""}{r.name}
                            {r.isInternal && <span style={{ ...note, marginLeft: 6 }}>客戶不可見</span>}
                            {mode === "forward" && plan.schedule.critical.has(r.key) && <span style={{ ...note, marginLeft: 6, color: "var(--accent)" }}>關鍵路徑</span>}
                          </span>
                          <span style={{ flexShrink: 0, fontFamily: mono, fontSize: 11, color: "var(--text-mid)" }}>{range(r)}</span>
                          <span style={{ flexShrink: 0, width: 34, textAlign: "right", fontFamily: mono, fontSize: 11, color: "var(--text-subtle)" }}>{r.duration ? `${r.duration}d` : ""}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
                <div style={{ ...note, marginTop: 8 }}>階段的日期由底下項目自動彙總；寫入後可個別修改，相依（前置任務）會一併建立，改日期時會提示順延。</div>
              </>
            )}
          </>
        )}
      </ModalShell>
    </div>,
    document.body,
  );
}
