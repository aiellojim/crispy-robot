// 專案「時程」分頁（Phase 1b：可新增／編輯／刪除／上下移；拖曳是 1c）。
// 資料來自 tasks（沿用既有欄位）＋專案基本資料的日期；工作日曆來自 work_calendars／project_non_working_days。
// 版面約定：左側欄 sticky、右側時間軸橫向捲動；兩邊的列高來自同一份 model，所以一定對齊。
// 效能：列與 bar 不套 backdrop-filter，毛玻璃只在最外層容器套一次（見 docs/schedule-roadmap.md「風險」）。
import { useState, useEffect, useMemo, useRef } from "react";
import { buildCalendar, workdaysBetween } from "./dates.js";
import { normalizeTask, buildRows, statusOf, projectDateItems } from "./tree.js";
import { ZOOMS, computeRange, dayIndex, monthSegments, weekTicks, uncoveredYears, localTodayIso } from "./layout.js";
import { newForm, formFromTask, buildDbRow, toStateTask, nextSortOrder, moveSibling } from "./taskModel.js";
import TaskEditor from "./TaskEditor.jsx";
import { CTA_CLASS } from "../glassFx.js";

const ROW_H = 38;
const GROUP_H = 28;
const HEAD_H = 24; // 表頭每一層的高度，共兩層
const LEFT_W = 420;
const COL_DATE = 124;
const COL_WD = 40;
const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];

const STATUS = {
  done:        { color: "var(--green)", track: 0.3 },
  overdue:     { color: "var(--red)", track: 0.3 },
  active:      { color: "var(--accent)", track: 0.3 },
  upcoming:    { color: "var(--accent)", track: 0.18 },
  unscheduled: { color: "var(--text-subtle)", track: 0.2 },
};
const STATUS_LABEL = { done: "已完成", overdue: "已逾期", active: "進行中", upcoming: "尚未開始", unscheduled: "未排程" };

const mono = "'DM Mono',monospace";

const noopHook = () => {};

export default function SchedulePage({ db, projectId, region, info, tasks, glass, onTasksChange, confirm, useEsc = noopHook }) {
  const [zoom, setZoom] = useState("week");
  const [editor, setEditor] = useState(null); // { mode: "new" | "edit", form }
  const [hoverId, setHoverId] = useState(null);
  const calKey = `${region || ""}|${projectId}`;
  const [calState, setCalState] = useState({ key: "", status: "loading", regionRows: [], projectRows: [], error: "" });
  // 換專案／地區時，舊的結果對不上 key，就視為載入中（不在 effect 內同步 setState）
  const cal = useMemo(
    () => (calState.key === calKey ? calState : { key: calKey, status: "loading", regionRows: [], projectRows: [], error: "" }),
    [calState, calKey],
  );
  const scrollRef = useRef(null);
  const today = localTodayIso();
  const todayYear = today.slice(0, 4);

  // ── 工作日曆 ──
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const none = Promise.resolve({ data: [], error: null });
        const [r1, r2] = await Promise.all([
          region ? db.from("work_calendars").select("day,kind,name").eq("region", region) : none,
          db.from("project_non_working_days").select("day,kind,name").eq("project_id", projectId),
        ]);
        if (r1.error) throw r1.error;
        if (r2.error) throw r2.error;
        if (!off) setCalState({ key: calKey, status: "ready", regionRows: r1.data ?? [], projectRows: r2.data ?? [], error: "" });
      } catch (e) {
        if (!off) setCalState({ key: calKey, status: "error", regionRows: [], projectRows: [], error: e?.message || String(e) });
      }
    })();
    return () => { off = true; };
  }, [db, region, projectId, calKey]);

  const calendar = useMemo(() => buildCalendar({
    regionRows: cal.regionRows,
    projectRows: cal.projectRows,
    coveredYears: [...new Set(cal.regionRows.map((r) => +r.day.slice(0, 4)))],
  }), [cal]);
  const holidayNames = useMemo(() => {
    const m = new Map();
    for (const r of [...cal.regionRows, ...cal.projectRows]) if (r.kind === "holiday") m.set(r.day, r.name || "休息日");
    return m;
  }, [cal]);

  // ── 項目與列模型 ──
  const items = useMemo(() => (tasks ?? []).map(normalizeTask), [tasks]);
  const taskRows = useMemo(() => buildRows(items), [items]);
  const projRows = useMemo(
    () => projectDateItems(info).map((it) => ({ item: it, depth: 0, hasChildren: false, start: it.start, end: it.end, rolled: false })),
    [info?.launchDate, info?.batch1Deadline, info?.batch2Deadline], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const model = useMemo(() => {
    const m = [];
    const withGroups = projRows.length > 0 && taskRows.length > 0;
    if (projRows.length) { if (withGroups) m.push({ type: "group", label: "專案日期（來自專案資訊，唯讀）" }); projRows.forEach((r) => m.push({ type: "item", row: r })); }
    if (taskRows.length) { if (withGroups) m.push({ type: "group", label: "任務" }); taskRows.forEach((r) => m.push({ type: "item", row: r })); }
    let y = 0;
    return m.map((x) => { const h = x.type === "group" ? GROUP_H : ROW_H; const o = { ...x, h, y }; y += h; return o; });
  }, [projRows, taskRows]);
  const bodyH = model.length ? model[model.length - 1].y + model[model.length - 1].h : 0;

  const range = useMemo(() => {
    const ds = [];
    for (const { type, row } of model) if (type === "item") ds.push(row.start, row.end);
    return computeRange(ds, today);
  }, [model, today]);
  const px = ZOOMS[zoom].px;
  const totalW = range.days * px;
  const todayIdx = dayIndex(range, today);

  const itemRows = model.filter((x) => x.type === "item");
  const hasItems = itemRows.length > 0;

  // 進入、換縮放時把今天捲到左側欄右邊一點的位置
  const lastStart = useRef(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, todayIdx * px - 120);
    lastStart.current = range.startN;
  }, [zoom, cal.status, hasItems]); // eslint-disable-line react-hooks/exhaustive-deps
  // 編輯後顯示範圍的起點變了（例如新增一個更早的項目）：補償捲動位置，畫面不要跳
  useEffect(() => {
    const el = scrollRef.current;
    if (el && lastStart.current != null && lastStart.current !== range.startN) {
      el.scrollLeft += (lastStart.current - range.startN) * px;
      lastStart.current = range.startN;
    }
  }, [range.startN]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── 編輯：寫入 tasks 成功後才更新畫面狀態；失敗 throw，由編輯視窗顯示錯誤 ──
  const openNew = () => setEditor({ mode: "new", form: newForm({ today, cal: calendar }) });
  const openEdit = (id) => {
    const t = (tasks ?? []).find((x) => x.id === id);
    if (t) setEditor({ mode: "edit", form: formFromTask(t, calendar) });
  };
  const saveForm = async (form) => {
    const existing = (tasks ?? []).find((t) => t.id === form.id);
    const id = existing ? existing.id : crypto.randomUUID();
    const sameParent = existing && (existing.parent_id || "") === (form.parentId || "");
    const sortOrder = sameParent ? (existing.sort_order ?? 0) : nextSortOrder(items.filter((i) => i.id !== id), form.parentId);
    const row = buildDbRow(form, { projectId, sortOrder, id });
    const { error } = await db.from("tasks").upsert(row);
    if (error) throw new Error(error.message || "儲存失敗");
    const st = toStateTask(row);
    onTasksChange((prev) => (prev.some((t) => t.id === id) ? prev.map((t) => (t.id === id ? { ...t, ...st } : t)) : [...prev, st]));
  };
  const deleteCurrent = async () => {
    const id = editor.form.id;
    const kids = items.filter((i) => i.parentId === id).length;
    const ok = await confirm({
      title: "刪除項目",
      message: `確定要刪除「${editor.form.name || "（未命名）"}」嗎？${kids ? `底下的 ${kids} 個項目會移到最上層。` : ""}此操作無法還原。`,
      confirmLabel: "刪除",
    });
    if (!ok) return false;
    const { error } = await db.from("tasks").delete().eq("id", id);
    if (error) throw new Error(error.message || "刪除失敗");
    onTasksChange((prev) => prev.filter((t) => t.id !== id).map((t) => (t.parent_id === id ? { ...t, parent_id: null } : t)));
    return true;
  };
  const moveCurrent = async (dir) => {
    const ups = moveSibling(items, editor.form.id, dir);
    if (!ups.length) return;
    const results = await Promise.all(ups.map((u) => db.from("tasks").update({ sort_order: u.sort_order }).eq("id", u.id)));
    const okMap = new Map(ups.filter((_, i) => !results[i].error).map((u) => [u.id, u.sort_order]));
    if (okMap.size) onTasksChange((prev) => prev.map((t) => (okMap.has(t.id) ? { ...t, sort_order: okMap.get(t.id) } : t)));
    const bad = results.find((r) => r.error);
    if (bad) throw new Error(bad.error.message || "排序失敗");
  };
  const editingId = editor?.mode === "edit" ? editor.form.id : null;
  const regionLabel = region || "";
  const warnings = [];
  if (cal.status === "error") warnings.push(`無法載入假日資料（${cal.error}），目前只排除週末。`);
  else if (cal.status === "ready") {
    if (!regionLabel) warnings.push("此專案尚未選擇地區，工作日只排除週末。");
    else if (cal.regionRows.length === 0) warnings.push(`「${regionLabel}」尚無假日資料，工作日只排除週末；可用專案自訂休息日補上。`);
    else {
      const ys = uncoveredYears(range, calendar);
      if (ys.length) warnings.push(`${ys.join("、")} 年尚無「${regionLabel}」的假日資料，該年只排除週末，工作日數可能不準。`);
    }
  }

  const fmt = (iso) => (iso.slice(0, 4) === todayYear ? iso.slice(5).replace("-", "/") : iso.slice(2).replace(/-/g, "/"));
  const dateText = (row) => {
    if (!row.start || !row.end) return "未排程";
    return row.start === row.end ? fmt(row.start) : `${fmt(row.start)}–${fmt(row.end)}`;
  };

  // ── 左側欄 ──
  const leftHead = (
    <div style={{ height: HEAD_H * 2, display: "grid", gridTemplateColumns: `1fr ${COL_DATE}px ${COL_WD}px`, alignItems: "end",
      padding: "0 10px 5px", borderBottom: "1px solid var(--border)", fontSize: 11, color: "var(--text-subtle)", fontWeight: 400 }}>
      <span>名稱</span><span>日期</span><span style={{ textAlign: "right" }} title="工作日數（含起訖日）">工日</span>
    </div>
  );
  const leftRows = model.map((x, i) => {
    if (x.type === "group") {
      return <div key={`g${i}`} style={{ height: x.h, display: "flex", alignItems: "center", padding: "0 10px", fontSize: 11, fontWeight: 500,
        color: "var(--text-mid)", background: "var(--surface-raised)", borderBottom: "1px solid var(--border)" }}>{x.label}</div>;
    }
    const { row } = x;
    const it = row.item;
    const st = it.derived ? null : statusOf(row, today);
    const wd = row.start && row.end && it.kind !== "milestone" ? workdaysBetween(row.start, row.end, calendar) : null;
    const dim = st === "done";
    const marker = it.kind === "milestone" ? "◆" : it.kind === "phase" ? "▾" : "▬";
    return (
      <div key={it.id} title={it.derived ? "專案資訊的日期，請到「專案資訊」修改" : it.description || "點一下編輯"}
        role={it.derived ? undefined : "button"} tabIndex={it.derived ? undefined : 0}
        onClick={it.derived ? undefined : () => openEdit(it.id)}
        onKeyDown={it.derived ? undefined : (e) => { if (e.key === "Enter") openEdit(it.id); }}
        onMouseEnter={it.derived ? undefined : () => setHoverId(it.id)} onMouseLeave={it.derived ? undefined : () => setHoverId(null)}
        style={{ height: x.h, display: "grid", gridTemplateColumns: `1fr ${COL_DATE}px ${COL_WD}px`, alignItems: "center",
          padding: "0 10px", borderBottom: "1px solid var(--border)", fontSize: 13, boxSizing: "border-box",
          cursor: it.derived ? "default" : "pointer", background: hoverId === it.id ? "var(--row-hover)" : "transparent" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, paddingLeft: row.depth * 16 }}>
          <span style={{ fontSize: 9, flexShrink: 0, color: it.derived ? "var(--purple)" : st ? STATUS[st].color : "var(--text-subtle)" }}>{marker}</span>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0,
            color: "var(--text)", fontWeight: it.kind === "phase" ? 500 : 400, opacity: dim ? 0.55 : 1,
            textDecoration: dim ? "line-through" : "none" }}>{it.name}</span>
          {!it.derived && !it.isInternal && (
            <span style={{ fontSize: 10, flexShrink: 0, padding: "1px 6px", borderRadius: 10, background: "var(--accent-light)", color: "var(--accent-text)" }}>客戶可見</span>
          )}
          {it.pic && <span style={{ fontSize: 10, flexShrink: 0, color: "var(--text-subtle)" }}>{it.pic}</span>}
        </div>
        <span style={{ fontFamily: mono, fontSize: 11, color: row.start ? "var(--text-mid)" : "var(--text-subtle)", whiteSpace: "nowrap" }}
          title={row.start ? `${row.start}${row.end && row.end !== row.start ? ` → ${row.end}` : ""}${row.rolled ? "（由子項目彙總）" : ""}` : undefined}>
          {dateText(row)}{row.rolled ? "*" : ""}
        </span>
        <span style={{ fontFamily: mono, fontSize: 11, textAlign: "right", color: "var(--text-mid)" }}>{wd ?? "—"}</span>
      </div>
    );
  });

  // ── 右側時間軸 ──
  const months = monthSegments(range);
  const ticks = weekTicks(range);
  const showShade = px >= 10;

  const header = (
    <div style={{ position: "relative", height: HEAD_H * 2, borderBottom: "1px solid var(--border)" }}>
      {months.map((m) => (
        <div key={m.key} style={{ position: "absolute", left: m.from * px, width: m.len * px, top: 0, height: HEAD_H, boxSizing: "border-box",
          borderLeft: "1px solid var(--border)", display: "flex", alignItems: "center", fontSize: 11, fontWeight: 500,
          color: "var(--text-mid)", whiteSpace: "nowrap", overflow: "clip" }}>
          {/* 月份標籤 sticky：橫向捲動時停在左側欄右邊；overflow:clip 不建立捲動容器，sticky 仍有效，也避免標籤蓋到下一個月 */}
          {m.len * px >= 60 && <span style={{ position: "sticky", left: LEFT_W + 6, paddingLeft: 6 }}>{m.label}</span>}
        </div>
      ))}
      {zoom === "day"
        ? Array.from({ length: range.days }, (_, i) => {
            const n = range.startN + i;
            const iso = new Date(n * 86400000).toISOString().slice(0, 10);
            const off = !calendar.isWorkdayN(n);
            const hol = holidayNames.get(iso);
            const isToday = i === todayIdx;
            return (
              <div key={i} title={hol ? `${iso} ${hol}` : iso}
                style={{ position: "absolute", left: i * px, width: px, top: HEAD_H, height: HEAD_H, boxSizing: "border-box", display: "flex",
                  alignItems: "center", justifyContent: "center", gap: 2, fontSize: 11, fontFamily: mono,
                  background: isToday ? "var(--red)" : "transparent",
                  color: isToday ? "#fff" : hol ? "var(--red)" : off ? "var(--text-subtle)" : "var(--text-mid)" }}>
                {+iso.slice(8, 10)}<span style={{ fontSize: 9, opacity: 0.7 }}>{WEEKDAY[new Date(n * 86400000).getUTCDay()]}</span>
              </div>
            );
          })
        : ticks.map((t) => (
            <div key={t.idx} style={{ position: "absolute", left: t.idx * px, width: 7 * px, top: HEAD_H, height: HEAD_H, boxSizing: "border-box",
              borderLeft: "1px solid var(--border)", padding: "0 4px", display: "flex", alignItems: "center", fontSize: 10,
              fontFamily: mono, color: "var(--text-subtle)", whiteSpace: "nowrap", overflow: "hidden" }}>{zoom === "week" ? t.label : t.short}</div>
          ))}
      {zoom !== "day" && (
        <div style={{ position: "absolute", left: todayIdx * px + px / 2 - 4, bottom: 0, width: 0, height: 0,
          borderLeft: "4px solid transparent", borderRight: "4px solid transparent", borderBottom: "6px solid var(--red)" }}/>
      )}
    </div>
  );

  const shade = [];
  if (showShade) {
    for (let i = 0; i < range.days; i++) {
      const n = range.startN + i;
      if (calendar.isWorkdayN(n)) continue;
      const iso = new Date(n * 86400000).toISOString().slice(0, 10);
      shade.push(<div key={i} style={{ position: "absolute", left: i * px, width: px, top: 0, bottom: 0, background: "var(--text)",
        opacity: holidayNames.has(iso) ? 0.1 : 0.05, pointerEvents: "none" }}/>);
    }
  }

  const bars = itemRows.map(({ row, y, h }) => {
    const it = row.item;
    if (!row.start || !row.end) return null;
    const i0 = dayIndex(range, row.start), i1 = dayIndex(range, row.end);
    const st = it.derived ? "upcoming" : statusOf(row, today);
    const color = it.derived ? "var(--purple)" : STATUS[st].color;
    const wd = it.kind !== "milestone" ? workdaysBetween(row.start, row.end, calendar) : null;
    const tip = `${it.name}\n${row.start}${row.end !== row.start ? ` → ${row.end}` : ""}${wd != null ? `（${wd} 個工作日）` : ""}\n${it.derived ? "專案資訊的日期" : STATUS_LABEL[st]}${!it.derived && it.progress ? ` · ${it.progress}%` : ""}`;
    if (it.kind === "milestone") {
      const past = it.derived && row.start < today;
      return (
        <div key={it.id} title={tip} onClick={it.derived ? undefined : () => openEdit(it.id)}
          style={{ position: "absolute", left: i0 * px + px / 2 - 7, top: y + (h - 14) / 2, width: 14, height: 14,
            boxSizing: "border-box", transform: "rotate(45deg)", border: `2px solid ${color}`, borderRadius: 2, cursor: it.derived ? "default" : "pointer",
            background: it.derived ? "var(--surface)" : color, opacity: past ? 0.5 : 1, zIndex: 3 }}/>
      );
    }
    const left = i0 * px, width = Math.max(px, (i1 - i0 + 1) * px);
    if (it.kind === "phase") {
      const c = "var(--text-mid)";
      return (
        <div key={it.id} title={tip} onClick={() => openEdit(it.id)}
          style={{ position: "absolute", left, top: y + h / 2 - 3, width, height: 6, background: c, opacity: 0.75, borderRadius: 2, zIndex: 3, cursor: "pointer" }}>
          <div style={{ position: "absolute", left: 0, top: -3, width: 2, height: 12, background: c }}/>
          <div style={{ position: "absolute", right: 0, top: -3, width: 2, height: 12, background: c }}/>
        </div>
      );
    }
    return (
      <div key={it.id} title={tip} onClick={() => openEdit(it.id)}
        style={{ position: "absolute", left, top: y + (h - 18) / 2, width, height: 18, boxSizing: "border-box",
          border: `1px solid ${color}`, borderRadius: 4, overflow: "hidden", zIndex: 3, cursor: "pointer" }}>
        <div style={{ position: "absolute", inset: 0, background: color, opacity: STATUS[st].track }}/>
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${it.progress}%`, background: color }}/>
      </div>
    );
  });

  const body = (
    <div style={{ position: "relative", height: bodyH }}>
      {shade}
      {model.map((x, i) => (
        <div key={i} style={{ position: "absolute", left: 0, right: 0, top: x.y, height: x.h, boxSizing: "border-box",
          borderBottom: "1px solid var(--border)", background: x.type === "group" ? "var(--surface-raised)" : "transparent", opacity: x.type === "group" ? 0.7 : 1 }}/>
      ))}
      {bars}
      <div style={{ position: "absolute", left: todayIdx * px + px / 2 - 1, top: 0, bottom: 0, width: 2, background: "var(--red)", opacity: 0.75,
        pointerEvents: "none", zIndex: 4 }}/>
    </div>
  );

  const legendItem = (swatch, text) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--text-canvas)" }}>{swatch}{text}</span>
  );
  const bar = (c, fill) => <span style={{ width: 18, height: 8, borderRadius: 3, border: `1px solid ${c}`, background: fill ? c : "transparent", display: "inline-block", boxSizing: "border-box" }}/>;
  const dia = (c, fill) => <span style={{ width: 9, height: 9, transform: "rotate(45deg)", border: `2px solid ${c}`, background: fill ? c : "var(--surface)", display: "inline-block", boxSizing: "border-box", borderRadius: 1 }}/>;

  return (
    <div style={{ animation: "fadeIn 0.25s ease" }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 500, color: "var(--text)", margin: "0 0 4px" }}>時程</h2>
          <p style={{ fontSize: 13, color: "var(--text-canvas)", margin: 0 }}>
            點一下項目可編輯；資料與「任務紀錄」相同，專案資訊的日期為唯讀
            {regionLabel && <span> · 工作日曆：{regionLabel}</span>}
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button onClick={openNew} className={CTA_CLASS} disabled={cal.status === "loading"}
          style={{ background: "var(--accent)", color: "var(--on-accent)", borderRadius: 8, padding: "8px 16px", fontSize: 13, fontWeight: 500,
            cursor: "pointer", fontFamily: "inherit", border: "none" }}>＋ 新增項目</button>
        <div style={{ display: "flex", gap: 6 }} role="group" aria-label="時間軸縮放">
          {Object.entries(ZOOMS).map(([k, z]) => (
            <button key={k} onClick={() => setZoom(k)}
              style={{ padding: "6px 16px", borderRadius: 20, fontFamily: "inherit", fontSize: 12, cursor: "pointer",
                border: `1px solid ${zoom === k ? "var(--accent)" : "var(--border)"}`,
                background: zoom === k ? "var(--accent)" : "var(--surface)",
                color: zoom === k ? "var(--on-accent)" : "var(--text-mid)" }}>{z.label}</button>
          ))}
        </div>
        </div>
      </div>

      {warnings.map((w, i) => (
        <div key={i} style={{ marginBottom: 12, padding: "9px 14px", borderRadius: 8, fontSize: 12, lineHeight: 1.6,
          background: "var(--amber-light)", color: "var(--amber)", border: "1px solid var(--border)" }}>⚠ {w}</div>
      ))}

      {cal.status === "loading" ? (
        <div style={{ ...glass, border: "1px solid var(--border)", borderRadius: 12, padding: "40px 0", textAlign: "center", fontSize: 13, color: "var(--text-mid)" }}>載入工作日曆…</div>
      ) : itemRows.length === 0 ? (
        <div style={{ ...glass, border: "1px solid var(--border)", borderRadius: 12, padding: "48px 24px", textAlign: "center", fontSize: 13, color: "var(--text-mid)", lineHeight: 1.8 }}>
          這個專案還沒有任何任務或日期。<br/>按「＋ 新增項目」開始排時程，或在「專案資訊」填上線日。
        </div>
      ) : (
        <div style={{ ...glass, border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden" }}>
          <div ref={scrollRef} style={{ overflowX: "auto", overflowY: "hidden" }}>
            <div style={{ display: "flex", width: LEFT_W + totalW, minWidth: "100%" }}>
              <div style={{ position: "sticky", left: 0, zIndex: 5, width: LEFT_W, flexShrink: 0, background: "var(--surface)", borderRight: "1px solid var(--border)" }}>
                {leftHead}
                {leftRows}
              </div>
              <div style={{ position: "relative", minWidth: totalW, flex: "1 0 auto" }}>
                {header}
                {body}
              </div>
            </div>
          </div>
        </div>
      )}

      {itemRows.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 18px", marginTop: 12, alignItems: "center" }}>
          {legendItem(dia("var(--accent)", true), "里程碑")}
          {legendItem(bar("var(--accent)", true), "任務（深色 = 進度）")}
          {legendItem(bar("var(--red)", true), "已逾期")}
          {legendItem(bar("var(--green)", true), "已完成")}
          {legendItem(dia("var(--purple)", false), "專案日期")}
          {showShade && legendItem(<span style={{ width: 14, height: 10, background: "var(--text)", opacity: 0.1, display: "inline-block", borderRadius: 2 }}/>, "週末／假日")}
          {legendItem(<span style={{ width: 2, height: 12, background: "var(--red)", display: "inline-block" }}/>, "今天")}
        </div>
      )}
      {editor && (
        <TaskEditor key={editor.form.id || "new"} mode={editor.mode} initial={editor.form} items={items} cal={calendar} useEsc={useEsc}
          childCount={editingId ? items.filter((i) => i.parentId === editingId).length : 0}
          canMoveUp={editingId ? moveSibling(items, editingId, -1).length > 0 : false}
          canMoveDown={editingId ? moveSibling(items, editingId, 1).length > 0 : false}
          onSave={saveForm} onDelete={deleteCurrent} onMove={moveCurrent} onClose={() => setEditor(null)}/>
      )}
    </div>
  );
}
