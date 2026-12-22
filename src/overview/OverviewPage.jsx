// 跨專案總覽：所有專案的里程碑放在同一條時間軸上，只看里程碑（不展開任務）。
// 每列一個專案：左邊健康度、名稱、PIC，右邊時間軸上的菱形＝里程碑、方塊＝批次期限、火箭色＝上線日。
import { useEffect, useRef, useState } from "react";
import { projectMilestones, milestonesInWindow, daysBetween, addDays } from "./milestones.js";
import { HEALTH_STYLE } from "../health/fromProject.js";
import { localTodayIso } from "../schedule/layout.js";

const RANGES = [{ v: 30, label: "30 天" }, { v: 60, label: "60 天" }, { v: 90, label: "90 天" }];
const BACK = 14;
const ROW = 40;
const LEVEL_ORDER = { red: 0, yellow: 1, green: 2 };
const KIND_COLOR = { launch: "var(--accent)", batch: "var(--purple)", milestone: "var(--text-mid)" };

const chip = (on) => ({
  padding: "6px 14px", borderRadius: 20, fontFamily: "inherit", fontSize: 12, cursor: "pointer",
  border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`, background: on ? "var(--accent-light)" : "var(--surface)",
  color: on ? "var(--accent-text)" : "var(--text-mid)",
});

function Mark({ m, x, onClick }) {
  const color = m.done ? "var(--green)" : m.overdue ? "var(--red)" : KIND_COLOR[m.kind];
  const size = m.kind === "launch" ? 12 : 10;
  const shape = m.kind === "batch"
    ? { borderRadius: 2 }
    : { transform: "rotate(45deg)", borderRadius: 2 };
  return (
    <button onClick={onClick} title={`${m.label} · ${m.date}${m.done ? "（已完成）" : m.overdue ? "（已過期、未完成）" : ""}`}
      aria-label={`${m.label} ${m.date}`}
      style={{ position: "absolute", left: x - size / 2, top: (ROW - size) / 2, width: size, height: size, padding: 0, cursor: "pointer",
        border: `2px solid ${color}`, background: m.done || m.kind === "launch" ? color : "var(--surface)", boxSizing: "border-box", ...shape }}/>
  );
}

export default function OverviewPage({ projects, healthById = {}, meName = "", onOpenSchedule }) {
  const today = localTodayIso();
  const [ahead, setAhead] = useState(60);
  const [mineOnly, setMineOnly] = useState(false);
  const [alertOnly, setAlertOnly] = useState(false);
  const boxRef = useRef(null);
  const [boxW, setBoxW] = useState(0);
  useEffect(() => { // 時間軸至少撐滿畫面寬度，不在右邊留一塊空白
    const el = boxRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth)); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const LEFT = boxW && boxW < 640 ? 150 : 260;
  const pxPerDay = Math.max(ahead <= 30 ? 22 : ahead <= 60 ? 13 : 9, (boxW - LEFT - 2) / (BACK + ahead + 1));
  const from = addDays(today, -BACK);
  const span = BACK + ahead;
  const width = (span + 1) * pxPerDay;
  const xOf = (iso) => Math.max(0, Math.min(span, daysBetween(from, iso))) * pxPerDay + pxPerDay / 2;

  const me = meName.trim().toLowerCase();
  const rows = projects
      .map((p) => ({ p, h: healthById[p.id], ms: milestonesInWindow(projectMilestones(p, today), today, { back: BACK, ahead }) }))
      .filter((r) => r.ms.length)
      .filter((r) => !mineOnly || (me && (r.p.info.pic || "").trim().toLowerCase() === me))
      .filter((r) => !alertOnly || (r.h && r.h.level !== "green"))
      .sort((a, b) => (LEVEL_ORDER[a.h?.level] ?? 3) - (LEVEL_ORDER[b.h?.level] ?? 3)
        || (a.ms.find((m) => !m.done)?.date || "9").localeCompare(b.ms.find((m) => !m.done)?.date || "9"));

  // 週刻度：每週一
  const ticks = [];
  for (let i = 0; i <= span; i++) {
    const d = addDays(from, i);
    if (new Date(d + "T00:00:00Z").getUTCDay() === 1) ticks.push(d);
  }

  return (
    <div className="ah-pad" style={{ paddingBlock: 28, animation: "fadeIn 0.25s ease" }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 500, color: "var(--text)", margin: "0 0 4px" }}>跨專案里程碑</h2>
          <p style={{ fontSize: 13, color: "var(--text-canvas)", margin: 0 }}>
            只列里程碑、批次期限與上線日；紅黃燈的專案排前面。點符號打開該專案的時程。
          </p>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {RANGES.map((r) => <button key={r.v} onClick={() => setAhead(r.v)} style={chip(ahead === r.v)}>未來 {r.label}</button>)}
          <button onClick={() => setMineOnly((v) => !v)} style={chip(mineOnly)} disabled={!meName} title={meName ? "" : "先在個人設定填顯示名稱"}>只看我負責的</button>
          <button onClick={() => setAlertOnly((v) => !v)} style={chip(alertOnly)}>只看紅黃燈</button>
        </div>
      </div>

      <div ref={boxRef}/>
      {rows.length === 0 ? (
        <div style={{ padding: "48px 12px", textAlign: "center", fontSize: 13, color: "var(--text-mid)", border: "1px dashed var(--border)", borderRadius: 12 }}>
          這段期間沒有符合條件的里程碑。
        </div>
      ) : (
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, background: "var(--surface)", overflow: "auto", maxHeight: "calc(100vh - 220px)" }}>
          <div style={{ display: "grid", gridTemplateColumns: `${LEFT}px ${width}px`, minWidth: LEFT + width }}>
            {/* 表頭 */}
            <div style={{ position: "sticky", top: 0, left: 0, zIndex: 3, background: "var(--surface)", borderBottom: "1px solid var(--border)", padding: "8px 14px", fontSize: 12, color: "var(--text-subtle)" }}>
              專案（{rows.length}）
            </div>
            <div style={{ position: "sticky", top: 0, zIndex: 2, background: "var(--surface)", borderBottom: "1px solid var(--border)", height: 32 }}>
              <div style={{ position: "relative", height: "100%" }}>
                {ticks.map((d) => (
                  <span key={d} style={{ position: "absolute", left: xOf(d) - pxPerDay / 2, top: 9, fontSize: 11, color: "var(--text-subtle)", whiteSpace: "nowrap" }}>
                    {Number(d.slice(5, 7))}/{Number(d.slice(8, 10))}
                  </span>
                ))}
              </div>
            </div>
            {rows.map(({ p, h, ms }) => {
              const st = h ? HEALTH_STYLE[h.level] : null;
              return [
                <div key={p.id + "l"} style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--surface)", height: ROW, borderBottom: "1px solid var(--border)",
                  display: "flex", alignItems: "center", gap: 8, padding: "0 14px", minWidth: 0 }}>
                  {st && <span title={`${st.label}${h.reasons.length ? "\n" + h.reasons.map((r) => "・" + r.text).join("\n") : ""}`}
                    style={{ width: 9, height: 9, borderRadius: "50%", background: st.dot, flexShrink: 0 }}/>}
                  <button onClick={() => onOpenSchedule(p.id)} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit",
                    fontSize: 13, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "left", flex: 1, minWidth: 0 }}>
                    {p.info.name || "（未命名）"}
                  </button>
                  {p.info.pic && LEFT > 200 && <span style={{ fontSize: 11, color: "var(--text-subtle)", flexShrink: 0 }}>{p.info.pic}</span>}
                </div>,
                <div key={p.id + "r"} style={{ position: "relative", height: ROW, borderBottom: "1px solid var(--border)" }}>
                  {ticks.map((d) => <span key={d} style={{ position: "absolute", left: xOf(d) - pxPerDay / 2, top: 0, bottom: 0, width: 1, background: "var(--border)", opacity: 0.5 }}/>)}
                  <span style={{ position: "absolute", left: xOf(today), top: 0, bottom: 0, width: 2, background: "var(--accent)", opacity: 0.35 }}/>
                  {ms.map((m, i) => <Mark key={i} m={m} x={xOf(m.date)} onClick={() => onOpenSchedule(p.id)}/>)}
                </div>,
              ];
            })}
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 12, fontSize: 11, color: "var(--text-canvas)" }}>
        <span>◆ 里程碑</span><span>■ 批次期限</span><span style={{ color: "var(--accent)" }}>◆ 上線日</span>
        <span style={{ color: "var(--red)" }}>紅框＝已過期未完成（視窗外的也會畫在最左邊）</span><span style={{ color: "var(--green)" }}>綠色實心＝已完成</span>
        <span>直線＝今天</span>
      </div>
    </div>
  );
}
