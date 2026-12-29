// 專案「時程」分頁（Phase 1：可新增／編輯／刪除／上下移，以及拖曳移動、調整長度；Phase 2a：任務相依與箭頭）。
// 資料來自 tasks（沿用既有欄位）＋專案基本資料的日期；工作日曆來自 work_calendars／project_non_working_days；
// 相依來自 task_dependencies（FS＋lag，在編輯視窗設定「前置任務」；時間軸畫箭頭，違反時標紅）。
// 改了前置項目的日期（編輯儲存、拖曳）時，會算出要往後推的後續項目，先預覽、確認後以單一 RPC（schedule_apply_moves）寫入。
// 版面約定：左側欄 sticky、右側時間軸橫向捲動；兩邊的列高來自同一份 model，所以一定對齊。
// 效能：列與 bar 不套 backdrop-filter，毛玻璃只在最外層容器套一次（見 docs/schedule-roadmap.md「風險」）。
import { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { buildCalendar, workdaysBetween, toDayNumber } from "./dates.js";
import { normalizeTask, buildRows, statusOf, projectDateItems } from "./tree.js";
import { ZOOMS, computeRange, dayIndex, monthSegments, weekTicks, uncoveredYears, localTodayIso, sameSpan, overlapsSpan, spanLabel } from "./layout.js";
import { normalizeDep, evaluateDeps, diffDeps, downstreamIds } from "./graph.js";
import { planCascade } from "./cascade.js";
import { impactOf } from "./impact.js";
import { routeFS, toPath, arrowHead } from "./arrows.js";
import { newForm, formFromTask, buildDbRow, toStateTask, nextSortOrder, moveSibling, planDrag, patchOf, undoPatchOf, statePatch } from "./taskModel.js";
import TaskEditor from "./TaskEditor.jsx";
import ExportDialog from "./ExportDialog.jsx";
import ShiftPreview from "./ShiftPreview.jsx";
import TemplateDialog from "./TemplateDialog.jsx";
import BaselineDialog from "./BaselineDialog.jsx";
import BatchDeleteDialog from "./BatchDeleteDialog.jsx";
import { expandSelection, toggleSelection, planDelete } from "./batchDelete.js";
import { applyDelete } from "./deleteApply.js";
import { saveBaseline, loadBaselineInfo } from "./baseline.js";
import { TEMPLATES } from "./templates/index.js";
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
  // 影響分析（2c）：點左側列的小圖示選一個項目，高亮它的所有下游；換專案時自動取消
  const [impactSel, setImpactSel] = useState({ key: "", id: null });
  const impactId = impactSel.key === projectId ? impactSel.id : null;
  const [impactOpen, setImpactOpen] = useState(false); // 摘要列的延後清單：每次重新選取都先收合
  const setImpactId = (id) => { setImpactSel({ key: projectId, id }); setImpactOpen(false); };
  // 時間軸高亮：點表頭的日／週／月，整欄換底色，看那段時間有哪些項目在進行；再點同一格取消，換專案時自動取消
  const [hlSel, setHlSel] = useState({ key: "", span: null });
  const hl = hlSel.key === projectId ? hlSel.span : null;
  const toggleHl = (unit, from, len) => setHlSel((s) => {
    const span = { unit, from, len };
    return { key: projectId, span: s.key === projectId && sameSpan(s.span, span) ? null : span };
  });
  const hlOn = (unit, from) => hl?.unit === unit && hl.from === from;
  const [exporting, setExporting] = useState(false);
  // 批次刪除：selection 非 null = 勾選模式；換專案時自動離開
  const [selState, setSelState] = useState({ key: "", ids: null });
  const selection = selState.key === projectId ? selState.ids : null;
  const setSelection = (ids) => setSelState({ key: projectId, ids });
  const [deletePlan, setDeletePlan] = useState(null); // 預覽視窗內容
  const [applyingTpl, setApplyingTpl] = useState(false); // 套用標準範本視窗（3b）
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
  const fmt = (iso) => (iso.slice(0, 4) === todayYear ? iso.slice(5).replace("-", "/") : iso.slice(2).replace(/-/g, "/"));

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

  // ── 任務相依（task_dependencies）──
  const [depState, setDepState] = useState({ key: "", status: "loading", rows: [], error: "" });
  const dep = useMemo(
    () => (depState.key === projectId ? depState : { key: projectId, status: "loading", rows: [], error: "" }),
    [depState, projectId],
  );
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const { data, error } = await db.from("task_dependencies").select("id,predecessor_id,successor_id,type,lag_wd").eq("project_id", projectId);
        if (error) throw error;
        if (!off) setDepState({ key: projectId, status: "ready", rows: (data ?? []).map(normalizeDep), error: "" });
      } catch (e) {
        if (!off) setDepState({ key: projectId, status: "error", rows: [], error: e?.message || String(e) });
      }
    })();
    return () => { off = true; };
  }, [db, projectId]);
  const depRows = dep.rows;
  const changeDeps = (fn) => setDepState((s) => (s.key === projectId ? { ...s, rows: fn(s.rows) } : s));

  // ── 順延（Phase 2b）：預覽視窗以 Promise 回傳使用者的選擇 ──
  const [shiftAsk, setShiftAsk] = useState(null); // { ...視窗內容, resolve }
  const shiftAskRef = useRef(null);
  useEffect(() => { shiftAskRef.current = shiftAsk; });
  useEffect(() => () => shiftAskRef.current?.resolve("cancel"), []);
  const askShift = (cfg) => new Promise((resolve) => setShiftAsk({ ...cfg, resolve }));
  const chooseShift = (r) => { const a = shiftAsk; setShiftAsk(null); a?.resolve(r); };
  const retryShift = useRef(new Set()); // 項目已儲存但順延寫入失敗的 id：下次儲存時強制重算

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
  // 拖曳中的預覽：把新日期套在項目上重新排列（階段的彙總日期也會跟著變）；範圍（range）不用它，拖曳時座標才不會跳
  const [preview, setPreview] = useState(null); // Map id → { start, end }
  const [dragging, setDragging] = useState(null); // { id, mode }
  const viewRows = useMemo(
    () => (preview ? buildRows(items.map((it) => (preview.has(it.id) ? { ...it, ...preview.get(it.id) } : it))) : taskRows),
    [preview, items, taskRows],
  );
  const projRows = useMemo(
    () => projectDateItems(info).map((it) => ({ item: it, depth: 0, hasChildren: false, start: it.start, end: it.end, rolled: false })),
    [info?.launchDate, info?.batch1Deadline, info?.batch2Deadline], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const model = useMemo(() => {
    const m = [];
    const withGroups = projRows.length > 0 && viewRows.length > 0;
    if (projRows.length) { if (withGroups) m.push({ type: "group", label: "專案日期（來自專案資訊，唯讀）" }); projRows.forEach((r) => m.push({ type: "item", row: r })); }
    if (viewRows.length) { if (withGroups) m.push({ type: "group", label: "任務" }); viewRows.forEach((r) => m.push({ type: "item", row: r })); }
    let y = 0;
    return m.map((x) => { const h = x.type === "group" ? GROUP_H : ROW_H; const o = { ...x, h, y }; y += h; return o; });
  }, [projRows, viewRows]);
  const bodyH = model.length ? model[model.length - 1].y + model[model.length - 1].h : 0;

  const range = useMemo(() => {
    const ds = [];
    for (const r of [...projRows, ...taskRows]) ds.push(r.start, r.end);
    return computeRange(ds, today);
  }, [projRows, taskRows, today]);
  const px = ZOOMS[zoom].px;
  const totalW = range.days * px;
  const todayIdx = dayIndex(range, today);

  const itemRows = model.filter((x) => x.type === "item");
  const hasItems = itemRows.length > 0;

  // 相依檢查用目前畫面上的列（含拖曳預覽），所以拖動前置任務時箭頭會即時變紅
  const itemName = useMemo(() => new Map(items.map((i) => [i.id, i.name])), [items]);
  const depEval = useMemo(() => {
    const rowById = new Map();
    for (const x of model) if (x.type === "item" && !x.row.item.derived) rowById.set(x.row.item.id, { start: x.row.start, end: x.row.end });
    return evaluateDeps({ deps: depRows, rowById, cal: calendar });
  }, [model, depRows, calendar]);
  const violatedBySucc = useMemo(() => {
    const m = new Map();
    for (const e of depEval) if (e.status === "violated") m.set(e.dep.succ, [...(m.get(e.dep.succ) ?? []), e]);
    return m;
  }, [depEval]);

  // 高亮期間內有幾個項目在進行（階段與專案日期是匯總／唯讀列，不算）
  const hlCount = useMemo(
    () => (hl ? itemRows.filter(({ row }) => !row.item.derived && row.item.kind !== "phase" && overlapsSpan(range, row.start, row.end, hl)).length : 0),
    [hl, itemRows, range],
  );
  const impact = useMemo(
    () => (impactId && dep.status === "ready" ? impactOf({ id: impactId, items, deps: depRows, cal: calendar, today }) : null),
    [impactId, dep.status, items, depRows, calendar, today],
  );
  const hasDown = useMemo(() => new Set(depRows.map((d) => d.pred)), [depRows]); // 有後續項目的才顯示圖示
  const impactMove = useMemo(() => new Map((impact?.moves ?? []).map((m) => [m.id, m])), [impact]);
  useEsc(() => setImpactId(null), !!impact);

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

  // ── 基準線（2026-12-11）：套用範本時自動存、之後手動重存要寫理由；表還沒建時整段不顯示 ──
  const [blState, setBlState] = useState({ key: "", status: "loading", latest: null, template: null, count: 0 });
  const bl = blState.key === projectId ? blState : { key: projectId, status: "loading", latest: null, template: null, count: 0 };
  const [rebaselining, setRebaselining] = useState(false);
  useEffect(() => {
    let off = false;
    loadBaselineInfo(db, projectId).then((r) => { if (!off) setBlState({ key: projectId, ...r }); });
    return () => { off = true; };
  }, [db, projectId]);
  const recordBaseline = async (args) => {
    const row = await saveBaseline(db, { projectId, goLive: info?.launchDate || "", ...args });
    setBlState((s) => (s.key === projectId ? { ...s, status: "ready", latest: row, count: s.count + 1, template: row.template_id ? row : s.template } : s));
    return row;
  };
  const fmtTime = (ts) => { const d = new Date(ts); return isNaN(d) ? "" : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };

  // ── 套用標準範本（3b）：RPC 已在資料庫一次寫完，這裡只把回傳的列併進畫面狀態 ──
  const templateApplied = (res) => {
    const added = res.tasks.map(toStateTask);
    onTasksChange((prev) => [...prev, ...added.filter((t) => !prev.some((p) => p.id === t.id))]);
    changeDeps((rows) => [...rows, ...res.deps.map(normalizeDep).filter((d) => !rows.some((r) => r.id === d.id))]);
    setApplyingTpl(false);
    showToast({ msg: `已${res.mode === "append" ? "附加" : "建立"}範本：${res.stageCount} 個階段、${res.itemCount} 個項目、${res.depCount} 條相依` });
    // 啟動基準線：用套用後的完整時程（既有＋新加）存一份，並記下範本版本
    if (bl.status !== "unavailable") {
      const all = [...(tasks ?? []).filter((t) => !added.some((a) => a.id === t.id)), ...added];
      recordBaseline({ kind: "auto", templates: res.templates, tasks: all })
        .catch((e) => showToast({ msg: `時程已建立，但基準線沒有存成功：${e.message}`, tone: "error" }));
    }
  };

  // ── 編輯：寫入 tasks 成功後才更新畫面狀態；失敗 throw，由編輯視窗顯示錯誤 ──
  const openNew = () => setEditor({ mode: "new", form: newForm({ today, cal: calendar }) });
  const openEdit = (id) => {
    const t = (tasks ?? []).find((x) => x.id === id);
    if (t) setEditor({ mode: "edit", form: formFromTask(t, calendar) });
  };
  // 把編輯視窗的「前置任務」清單同步到 task_dependencies；失敗時項目本身已儲存，訊息要講清楚
  const syncDeps = async (succId, preds) => {
    const diff = diffDeps(depRows.filter((d) => d.succ === succId), preds);
    const fail = (e) => new Error(`項目已儲存，但前置任務沒有完整寫入：${e.message || "寫入錯誤"}；再按一次儲存可重試。`);
    if (diff.remove.length) {
      const { error } = await db.from("task_dependencies").delete().in("id", diff.remove);
      if (error) throw fail(error);
      changeDeps((rows) => rows.filter((d) => !diff.remove.includes(d.id)));
    }
    if (diff.update.length) {
      const rs = await Promise.all(diff.update.map((u) => db.from("task_dependencies").update({ lag_wd: u.lag }).eq("id", u.id)));
      const ok = new Map(diff.update.filter((_, i) => !rs[i].error).map((u) => [u.id, u.lag]));
      if (ok.size) changeDeps((rows) => rows.map((d) => (ok.has(d.id) ? { ...d, lag: ok.get(d.id) } : d)));
      const bad = rs.find((r) => r.error);
      if (bad) throw fail(bad.error);
    }
    if (diff.add.length) {
      const { data, error } = await db.from("task_dependencies")
        .insert(diff.add.map((a) => ({ project_id: projectId, predecessor_id: a.pred, successor_id: succId, type: "FS", lag_wd: a.lag })))
        .select("id,predecessor_id,successor_id,type,lag_wd");
      if (error) throw fail(error);
      changeDeps((rows) => [...rows, ...(data ?? []).map(normalizeDep)]);
    }
  };
  // 順延寫入：一個 RPC、同一個 transaction；任一列失敗整批回滾。entries：[{ id, kind, start, end, duration }]
  const writeMoves = async (entries) => {
    const { error } = await db.rpc("schedule_apply_moves", {
      p_project_id: projectId,
      p_moves: entries.map((e) => ({ id: e.id, kind: e.kind, start: e.start || null, end: e.end || null, duration: e.duration ?? null })),
    });
    if (error) throw new Error(error.message || "寫入錯誤");
  };
  const patchTasks = (entries) => onTasksChange((prev) => {
    const m = new Map(entries.map((e) => [e.id, statePatch(patchOf(e))]));
    return prev.map((t) => (m.has(t.id) ? { ...t, ...m.get(t.id) } : t));
  });
  const entryOfTask = (t, kind) => (kind === "milestone"
    ? { id: t.id, kind, start: t.deadline || null, end: t.deadline || null, duration: null }
    : { id: t.id, kind, start: t.period_start || null, end: t.period_end || null, duration: t.duration_wd ?? null });
  const moveEntry = (m) => ({ id: m.id, kind: m.kind, start: m.to.start, end: m.to.end, duration: m.duration });
  const planShift = (changes) => (dep.status === "ready" ? planCascade({ items, deps: depRows, changes, cal: calendar }) : { moves: [], keptDone: [], error: null });
  const fmtRange = (a, b) => (a === b ? fmt(a) : `${fmt(a)}–${fmt(b)}`);
  // 順延後的復原：把這些項目寫回目前（順延前）的日期
  const shiftUndo = (moves) => {
    const byId = new Map((tasks ?? []).map((t) => [t.id, t]));
    const undoAll = moves.map((m) => entryOfTask(byId.get(m.id) ?? { id: m.id }, m.kind));
    return async () => {
      patchTasks(undoAll);
      try { await writeMoves(undoAll); showToast({ msg: "已復原" }); }
      catch (e) { showToast({ msg: `復原失敗：${e.message}`, tone: "error" }); }
    };
  };

  const saveForm = async (form, preds) => {
    const existing = (tasks ?? []).find((t) => t.id === form.id);
    const id = existing ? existing.id : crypto.randomUUID();
    const sameParent = existing && (existing.parent_id || "") === (form.parentId || "");
    const sortOrder = sameParent ? (existing.sort_order ?? 0) : nextSortOrder(items.filter((i) => i.id !== id), form.parentId);
    const row = buildDbRow(form, { projectId, sortOrder, id, today });
    // 既有的任務／里程碑改了日期（或上次順延沒寫成功）：先算會連動哪些後續項目，讓使用者確認
    let shift = null;
    if (existing && row.kind !== "phase" && dep.status === "ready") {
      const before = normalizeTask(existing);
      const ns = row.kind === "milestone" ? row.deadline : row.period_start;
      const ne = row.kind === "milestone" ? row.deadline : row.period_end;
      if (ns && ne && (before.start !== ns || before.end !== ne || retryShift.current.has(id))) {
        const plan = planShift(new Map([[id, { start: ns, end: ne }]]));
        if (plan.moves.length) {
          const res = await askShift({
            heading: "順延後續項目",
            summary: `你把「${row.name}」改到 ${fmtRange(ns, ne)}，下面 ${plan.moves.length} 個後續項目會早於前置任務完成後的最早可開始日。要一起往後推嗎？`,
            moves: plan.moves, keptDone: plan.keptDone, allowOnly: true, onlyLabel: "只改這一項", cancelLabel: "取消，不儲存",
          });
          if (res === "cancel") return false;
          if (res === "all") { shift = plan.moves; retryShift.current.add(id); }
        }
      }
    }
    const { error } = await db.from("tasks").upsert(row);
    if (error) throw new Error(error.message || "儲存失敗");
    const st = toStateTask(row);
    onTasksChange((prev) => (prev.some((t) => t.id === id) ? prev.map((t) => (t.id === id ? { ...t, ...st } : t)) : [...prev, st]));
    if (preds) await syncDeps(id, preds);
    if (shift) {
      const undo = shiftUndo(shift);
      try { await writeMoves(shift.map(moveEntry)); }
      catch (e) { throw new Error(`項目已儲存，但後續項目沒有順延：${e.message}；再按一次儲存可重試。`, { cause: e }); }
      retryShift.current.delete(id);
      patchTasks(shift.map(moveEntry));
      showToast({ msg: `已順延 ${shift.length} 個後續項目`, undo });
    }
  };

  // 修正「已經違反」的相依：從最上游的前置開始，把會早於前置完成日的後續項目一次往後推（先預覽）
  const fixViolations = async () => {
    const ev = depEval.filter((e) => e.status === "violated");
    if (!ev.length) return;
    const cand = new Set(ev.map((e) => e.dep.pred));
    const roots = [...cand].filter((id) => ![...cand].some((o) => o !== id && downstreamIds(depRows, o).has(id)));
    const byId = new Map(items.map((i) => [i.id, i]));
    const plan = planShift(new Map(roots.filter((id) => byId.get(id)?.start).map((id) => [id, { start: byId.get(id).start, end: byId.get(id).end }])));
    if (!plan.moves.length) { showToast({ msg: plan.error ? "相依資料有循環，無法計算順延。" : "沒有可順延的項目（違反的項目已完成或沒有日期）。", tone: "error" }); return; }
    const res = await askShift({
      heading: "順延違反相依的項目",
      summary: `有 ${plan.moves.length} 個後續項目早於前置任務完成後的最早可開始日。要把它們往後推到最早可開始日嗎？`,
      moves: plan.moves, keptDone: plan.keptDone, allowOnly: false, cancelLabel: "取消",
    });
    if (res !== "all") return;
    const entries = plan.moves.map(moveEntry);
    const undo = shiftUndo(plan.moves);
    try { await writeMoves(entries); }
    catch (e) { showToast({ msg: `順延失敗：${e.message}；沒有任何項目被修改。`, tone: "error" }); return; }
    patchTasks(entries);
    showToast({ msg: `已順延 ${plan.moves.length} 個項目`, undo });
  };
  // 寫入刪除（單一交易），成功後同步畫面狀態
  const runDelete = async (plan) => {
    const res = await applyDelete(db, projectId, plan);
    const gone = new Set(plan.ids), touched = new Set(plan.touched), lags = new Map(plan.update.map((u) => [u.id, u.lag]));
    onTasksChange((prev) => prev.filter((t) => !gone.has(t.id)).map((t) => (gone.has(t.parent_id) ? { ...t, parent_id: null } : t)));
    changeDeps((rows) => [
      ...rows.filter((d) => !touched.has(d.id)).map((d) => (lags.has(d.id) ? { ...d, lag: lags.get(d.id) } : d)),
      ...res.deps.map(normalizeDep),
    ]);
    if (impactId && gone.has(impactId)) setImpactId(null);
  };
  const deleteCurrent = async () => {
    const id = editor.form.id;
    if (dep.status !== "ready") throw new Error("相依資料尚未載入，請重新整理頁面後再刪除");
    const plan = planDelete({ items, deps: depRows, ids: [id] });
    const kids = items.filter((i) => i.parentId === id).length;
    const nLinks = plan.add.length + plan.update.length;
    const ok = await confirm({
      title: "刪除項目",
      message: `確定要刪除「${editor.form.name || "（未命名）"}」嗎？${kids ? `底下的 ${kids} 個項目會移到最上層。` : ""}${plan.touched.length ? `與它相關的 ${plan.touched.length} 條相依會移除${nLinks ? `，前後任務重接 ${nLinks} 條` : ""}。` : ""}此操作無法還原。`,
      confirmLabel: "刪除",
    });
    if (!ok) return false;
    await runDelete(plan);
    return true;
  };
  const toggleSelected = (id) => setSelection(toggleSelection(items, selection, id));
  const previewBatchDelete = () => setDeletePlan(planDelete({ items, deps: depRows, ids: expandSelection(items, selection) }));
  const confirmBatchDelete = async () => {
    await runDelete(deletePlan);
    const n = deletePlan.ids.length;
    setDeletePlan(null); setSelection(null);
    showToast({ msg: `已刪除 ${n} 個項目` });
  };
  useEsc(() => setSelection(null), !!selection && !deletePlan);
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

  // ── 拖曳 ──
  // 滑鼠按下 → 移動超過 4px 才算拖曳（沒超過就是點一下，開編輯）→ 放開才寫入。拖曳中只更新預覽，不碰資料。
  // 移動量是日曆天，落點依方向對齊工作日（見 taskModel.planDrag）；Esc 取消；靠近左右邊緣會自動捲動。
  const ctx = useRef(null);
  useEffect(() => { ctx.current = { px, range, items, rows: taskRows, calendar, tasks, deps: depRows, depReady: dep.status === "ready" }; });
  const dragRef = useRef(null);
  const [toast, setToast] = useState(null); // { msg, tone, undo }
  const toastTimer = useRef(null);
  const showToast = (t) => {
    clearTimeout(toastTimer.current);
    setToast(t);
    toastTimer.current = setTimeout(() => setToast(null), t.undo ? 9000 : 5000);
  };
  useEffect(() => () => { clearTimeout(toastTimer.current); dragRef.current?.cleanup(); }, []);

  const commitDrag = async (row, mode, plan) => {
    const c = ctx.current;
    const byId = new Map((c.tasks ?? []).map((t) => [t.id, t]));
    const list = plan.map((p) => ({ id: p.id, patch: patchOf(p), undo: undoPatchOf(byId.get(p.id) ?? {}, p.kind) }));
    // 拖的是前置項目時，先算會連動哪些後續項目（預覽停在畫面上，讓使用者看到結果再決定）
    const cascade = c.depReady
      ? planCascade({ items: c.items, deps: c.deps, changes: new Map(plan.map((p) => [p.id, { start: p.start, end: p.end }])), cal: c.calendar })
      : { moves: [], keptDone: [] };
    let withShift = false;
    if (cascade.moves.length) {
      setPreview(new Map([...plan.map((p) => [p.id, { start: p.start, end: p.end }]), ...cascade.moves.map((m) => [m.id, m.to])]));
      const res = await askShift({
        heading: "順延後續項目",
        summary: `你把「${row.item.name}」${row.item.kind === "phase" ? "（含底下項目）" : ""}移到 ${fmtRange(plan.find((p) => p.id === row.item.id)?.start ?? plan[0].start, plan.find((p) => p.id === row.item.id)?.end ?? plan[0].end)}，下面 ${cascade.moves.length} 個後續項目會早於前置任務完成後的最早可開始日。要一起往後推嗎？`,
        moves: cascade.moves, keptDone: cascade.keptDone, allowOnly: true, onlyLabel: "只移動這一項", cancelLabel: "取消，不移動",
      });
      setPreview(null);
      if (res === "cancel") return;
      withShift = res === "all";
    } else setPreview(null);
    if (withShift) {
      const entries = [...plan.map((p) => ({ id: p.id, kind: p.kind, start: p.start, end: p.end, duration: p.duration })), ...cascade.moves.map(moveEntry)];
      const undoAll = entries.map((e) => entryOfTask(byId.get(e.id) ?? { id: e.id }, e.kind));
      patchTasks(entries); // 先更新畫面；RPC 是單一 transaction，失敗時資料庫沒有任何變動，只需還原畫面
      try { await writeMoves(entries); }
      catch (e) { patchTasks(undoAll); showToast({ msg: `移動失敗：${e.message}；已還原，沒有任何項目被修改。`, tone: "error" }); return; }
      const verb2 = mode === "move" ? "移動" : "調整";
      showToast({
        msg: `已${verb2}「${row.item.name}」，並順延 ${cascade.moves.length} 個後續項目`,
        undo: async () => {
          patchTasks(undoAll);
          try { await writeMoves(undoAll); showToast({ msg: "已復原" }); }
          catch (e) { showToast({ msg: `復原失敗：${e.message}`, tone: "error" }); }
        },
      });
      return;
    }
    const apply = (which) => onTasksChange((prev) => {
      const m = new Map(list.map((x) => [x.id, x[which]]));
      return prev.map((t) => (m.has(t.id) ? { ...t, ...statePatch(m.get(t.id)) } : t));
    });
    const write = async (which, only) => (await Promise.all(
      list.filter((_, i) => !only || only[i]).map((x) => db.from("tasks").update(x[which]).eq("id", x.id)),
    )).map((r) => r.error);
    apply("patch"); // 先更新畫面，寫入失敗再還原
    const errs = await Promise.all(list.map(async (x) => (await db.from("tasks").update(x.patch).eq("id", x.id)).error));
    const bad = errs.find(Boolean);
    const name = row.item.name;
    if (bad) {
      apply("undo");
      await write("undo", errs.map((e) => !e)); // 已成功寫入的也還原回去
      showToast({ msg: `移動失敗：${bad.message || "寫入錯誤"}；已還原。`, tone: "error" });
      return;
    }
    const verb = mode === "move" ? "移動" : "調整";
    const extra = row.item.kind === "phase" ? `及底下 ${plan.filter((p) => p.id !== row.item.id).length} 個項目` : "";
    showToast({
      msg: `已${verb}「${name}」${extra}`,
      undo: async () => {
        apply("undo");
        const e2 = (await write("undo")).find(Boolean);
        showToast(e2 ? { msg: `復原失敗：${e2.message || "寫入錯誤"}`, tone: "error" } : { msg: "已復原" });
      },
    });
  };

  const startDragRef = useRef(null);
  const beginDrag = (e, row, mode) => startDragRef.current?.(e, row, mode); // 事件處理用；render 時不讀 ref
  const startDrag = (e, row, mode) => {
    if (e.button !== 0 || dragRef.current) return;
    const el = scrollRef.current;
    if (!el || !ctx.current) return;
    e.preventDefault();
    e.stopPropagation();
    const d = { id: row.item.id, x0: e.clientX, s0: el.scrollLeft, lastX: e.clientX, moved: false, plan: [], key: "", cleanup: null };
    dragRef.current = d;
    const sN = toDayNumber(row.start), eN = toDayNumber(row.end);
    const { range: r0 } = ctx.current;
    // 可拖的日曆天範圍：不超出顯示範圍；拖左端不能越過終點、拖右端不能越過起日
    const lo = mode === "end" ? sN - eN : r0.startN - sN;
    const hi = mode === "start" ? eN - sN : r0.endN - eN;
    const recompute = () => {
      const c = ctx.current;
      const raw = d.lastX + el.scrollLeft - (d.x0 + d.s0);
      if (!d.moved && Math.abs(raw) < 4) return;
      if (!d.moved) { d.moved = true; document.body.style.cursor = mode === "move" ? "grabbing" : "ew-resize"; setDragging({ id: d.id, mode }); }
      const delta = Math.max(lo, Math.min(hi, Math.round(raw / c.px)));
      const plan = planDrag({ items: c.items, rows: c.rows, id: d.id, mode, delta, cal: c.calendar });
      d.plan = plan;
      const key = plan.map((p) => `${p.id}:${p.start}:${p.end}`).join("|");
      if (key !== d.key) { d.key = key; setPreview(plan.length ? new Map(plan.map((p) => [p.id, { start: p.start, end: p.end }])) : null); }
    };
    const onMove = (ev) => { d.lastX = ev.clientX; recompute(); };
    const tick = setInterval(() => {
      if (!d.moved) return;
      const rc = el.getBoundingClientRect();
      // 只在「往那個方向拖了一段」時才自動捲動，否則項目本來就在邊緣時一按下去畫面就會亂跑
      if (d.lastX > rc.right - 48 && d.lastX > d.x0 + 16) el.scrollLeft += 18;
      else if (d.lastX < rc.left + LEFT_W + 48 && d.lastX < d.x0 - 16) el.scrollLeft -= 18;
    }, 30);
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      el.removeEventListener("scroll", recompute);
      clearInterval(tick);
      document.body.style.cursor = "";
      dragRef.current = null;
    };
    const onUp = () => {
      cleanup();
      setDragging(null);
      if (!d.moved) { openEdit(d.id); return; }
      if (d.plan.length) commitDrag(row, mode, d.plan);
      else setPreview(null);
    };
    const onCancel = () => { cleanup(); setDragging(null); setPreview(null); };
    const onKey = (ev) => { if (ev.key === "Escape") onCancel(); };
    d.cleanup = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    el.addEventListener("scroll", recompute);
  };
  useEffect(() => { startDragRef.current = startDrag; });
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

  if (dep.status === "error") warnings.push(`無法載入任務相依（${dep.error}），箭頭與「前置任務」暫時無法使用。`);
  const nViolated = violatedBySucc.size;
  if (nViolated) warnings.push(`有 ${nViolated} 個項目的起日早於前置任務完成後的最早可開始日（箭頭標紅）。可以按「預覽並順延」一次往後推，或手動調整日期。`);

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
    const picking = !!selection && !it.derived;
    const picked = picking && selection.has(it.id);
    const activate = () => (selection ? toggleSelected(it.id) : openEdit(it.id));
    return (
      <div key={it.id} title={it.derived ? "專案資訊的日期，請到「專案資訊」修改" : picking ? "點一下勾選" : it.description || "點一下編輯"}
        role={it.derived ? undefined : "button"} tabIndex={it.derived ? undefined : 0}
        onClick={it.derived ? undefined : activate}
        onKeyDown={it.derived ? undefined : (e) => { if (e.key === "Enter") activate(); }}
        onMouseEnter={it.derived ? undefined : () => setHoverId(it.id)} onMouseLeave={it.derived ? undefined : () => setHoverId(null)}
        style={{ height: x.h, display: "grid", gridTemplateColumns: `1fr ${COL_DATE}px ${COL_WD}px`, alignItems: "center",
          padding: "0 10px", borderBottom: "1px solid var(--border)", fontSize: 13, boxSizing: "border-box",
          cursor: it.derived ? "default" : "pointer", opacity: impact && !impact.members.has(it.id) ? 0.4 : 1,
          background: picked ? "var(--accent-light)" : hoverId === it.id ? "var(--row-hover)" : impact?.members.has(it.id) ? "var(--accent-light)" : "transparent" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, paddingLeft: row.depth * 16 }}>
          {picking && (
            <input type="checkbox" checked={picked} aria-label={`勾選 ${it.name}`} onChange={() => toggleSelected(it.id)}
              onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") e.stopPropagation(); }}
              style={{ margin: 0, flexShrink: 0, accentColor: "var(--accent)", cursor: "pointer" }}/>
          )}
          <span style={{ fontSize: 9, flexShrink: 0, color: it.derived ? "var(--purple)" : st ? STATUS[st].color : "var(--text-subtle)" }}>{marker}</span>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0,
            color: "var(--text)", fontWeight: it.kind === "phase" ? 500 : 400, opacity: dim ? 0.55 : 1,
            textDecoration: dim ? "line-through" : "none" }}>{it.name}</span>
          {!it.derived && !it.isInternal && (
            <span style={{ fontSize: 10, flexShrink: 0, padding: "1px 6px", borderRadius: 10, background: "var(--accent-light)", color: "var(--accent-text)" }}>客戶可見</span>
          )}
          {it.pic && <span style={{ fontSize: 10, flexShrink: 0, color: "var(--text-subtle)" }}>{it.pic}</span>}
          {impactMove.has(it.id) && (
            <span style={{ fontSize: 10, flexShrink: 0, padding: "1px 6px", borderRadius: 10, background: "var(--accent)", color: "var(--on-accent)", fontFamily: mono }}>+{impactMove.get(it.id).shiftWd}</span>
          )}
          {violatedBySucc.has(it.id) && (
            <span style={{ fontSize: 10, flexShrink: 0, padding: "1px 6px", borderRadius: 10, background: "var(--red-light)", color: "var(--red)" }}
              title={violatedBySucc.get(it.id).map((e) => `起日早於前置任務「${itemName.get(e.dep.pred) ?? ""}」完成後的最早可開始日 ${e.earliest}（早了 ${e.slipWd} 個工作日）`).join("\n")}>早於前置</span>
          )}
          {!it.derived && !selection && hasDown.has(it.id) && (() => {
            const on = impactId === it.id;
            return (
              <button type="button" aria-label="顯示影響範圍" aria-pressed={on}
                onClick={(e) => { e.stopPropagation(); setImpactId(on ? null : it.id); }}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") e.stopPropagation(); }} /* Enter 不能傳到列（會開編輯）；Esc 要能傳到 window */
                style={{ marginLeft: "auto", marginRight: 10, flexShrink: 0, width: 20, height: 20, padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center",
                  borderRadius: 6, border: "none", cursor: "pointer", fontFamily: "inherit",
                  background: on ? "var(--accent)" : "transparent", color: on ? "var(--on-accent)" : "var(--text-subtle)",
                  opacity: on || hoverId === it.id ? 1 : 0.4 }}>
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
                  <circle cx="3" cy="7" r="1.7" fill="currentColor" stroke="none"/><circle cx="11" cy="3" r="1.7"/><circle cx="11" cy="11" r="1.7"/>
                  <path d="M4.6 6.3 9.5 3.6M4.6 7.7 9.5 10.4"/>
                </svg>
              </button>
            );
          })()}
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
        <div key={m.key} onClick={() => toggleHl("month", m.from, m.len)} title={`${m.label}：點一下高亮整個月（再點取消）`}
          style={{ position: "absolute", left: m.from * px, width: m.len * px, top: 0, height: HEAD_H, boxSizing: "border-box", cursor: "pointer",
          borderLeft: "1px solid var(--border)", display: "flex", alignItems: "center", fontSize: 11, fontWeight: 500,
          background: hlOn("month", m.from) ? "var(--accent-light)" : "transparent", boxShadow: hlOn("month", m.from) ? "inset 0 -2px 0 var(--accent)" : "none",
          color: hlOn("month", m.from) ? "var(--accent)" : "var(--text-mid)", whiteSpace: "nowrap", overflow: "clip" }}>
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
            const sel = hlOn("day", i);
            return (
              <div key={i} onClick={() => toggleHl("day", i, 1)} title={`${hol ? `${iso} ${hol}` : iso}（點一下高亮這一天，再點取消）`}
                style={{ position: "absolute", left: i * px, width: px, top: HEAD_H, height: HEAD_H, boxSizing: "border-box", display: "flex", cursor: "pointer",
                  alignItems: "center", justifyContent: "center", gap: 2, fontSize: 11, fontFamily: mono,
                  background: isToday ? "var(--red)" : sel ? "var(--accent-light)" : "transparent",
                  boxShadow: sel ? "inset 0 -2px 0 var(--accent)" : "none",
                  color: isToday ? "#fff" : sel ? "var(--accent)" : hol ? "var(--red)" : off ? "var(--text-subtle)" : "var(--text-mid)" }}>
                {+iso.slice(8, 10)}<span style={{ fontSize: 9, opacity: 0.7 }}>{WEEKDAY[new Date(n * 86400000).getUTCDay()]}</span>
              </div>
            );
          })
        : ticks.map((t) => (
            <div key={t.idx} onClick={() => toggleHl("week", t.idx, 7)} title={`${t.iso} 起的一週：點一下高亮（再點取消）`}
              style={{ position: "absolute", left: t.idx * px, width: 7 * px, top: HEAD_H, height: HEAD_H, boxSizing: "border-box", cursor: "pointer",
              borderLeft: "1px solid var(--border)", padding: "0 4px", display: "flex", alignItems: "center", fontSize: 10,
              background: hlOn("week", t.idx) ? "var(--accent-light)" : "transparent", boxShadow: hlOn("week", t.idx) ? "inset 0 -2px 0 var(--accent)" : "none",
              fontFamily: mono, color: hlOn("week", t.idx) ? "var(--accent)" : "var(--text-subtle)", whiteSpace: "nowrap", overflow: "hidden" }}>{zoom === "week" ? t.label : t.short}</div>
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

  // 影響分析：不在範圍內的淡化，範圍內的加外框（選取的較粗）
  const dimOf = (id) => (impact && !impact.members.has(id) ? 0.28 : 1);
  const ringOf = (id) => (!impact ? undefined : id === impact.id ? "0 0 0 2px var(--accent)" : impact.downstream.has(id) ? "0 0 0 1.5px var(--accent)" : undefined);
  const bars = itemRows.map(({ row, y, h }) => {
    const it = row.item;
    if (!row.start || !row.end) return null;
    const i0 = dayIndex(range, row.start), i1 = dayIndex(range, row.end);
    const st = it.derived ? "upcoming" : statusOf(row, today);
    const color = it.derived ? "var(--purple)" : STATUS[st].color;
    const wd = it.kind !== "milestone" ? workdaysBetween(row.start, row.end, calendar) : null;
    const tip = `${it.name}\n${row.start}${row.end !== row.start ? ` → ${row.end}` : ""}${wd != null ? `（${wd} 個工作日）` : ""}\n${it.derived ? "專案資訊的日期" : STATUS_LABEL[st]}${!it.derived && it.progress ? ` · ${it.progress}%` : ""}${it.derived ? "" : it.kind === "task" ? "\n拖曳移動、拖兩端調整長度、點一下編輯" : "\n拖曳移動、點一下編輯"}`;
    if (it.kind === "milestone") {
      const past = it.derived && row.start < today;
      return (
        <div key={it.id} title={tip} data-drag={it.derived ? undefined : `${it.id}|move`}
          style={{ position: "absolute", left: i0 * px + px / 2 - 7, top: y + (h - 14) / 2, width: 14, height: 14, touchAction: "none",
            boxSizing: "border-box", transform: "rotate(45deg)", border: `2px solid ${color}`, borderRadius: 2, cursor: it.derived ? "default" : "grab",
            background: it.derived ? "var(--surface)" : color, opacity: (past ? 0.5 : 1) * dimOf(it.id), boxShadow: ringOf(it.id), zIndex: 3 }}/>
      );
    }
    const left = i0 * px, width = Math.max(px, (i1 - i0 + 1) * px);
    if (it.kind === "phase") {
      const c = "var(--text-mid)";
      return (
        <div key={it.id} title={tip} data-drag={`${it.id}|move`}
          style={{ position: "absolute", left, top: y + h / 2 - 3, width, height: 6, background: c, opacity: 0.75 * dimOf(it.id), borderRadius: 2, zIndex: 3, cursor: "grab", touchAction: "none" }}>
          {/* 階段本身比細，加一層透明的大一點的抓取區，比較好點 */}
          <div style={{ position: "absolute", left: 0, right: 0, top: -9, bottom: -9 }}/>
          <div style={{ position: "absolute", left: 0, top: -3, width: 2, height: 12, background: c }}/>
          <div style={{ position: "absolute", right: 0, top: -3, width: 2, height: 12, background: c }}/>
        </div>
      );
    }
    return (
      <div key={it.id} title={tip} data-drag={`${it.id}|move`}
        style={{ position: "absolute", left, top: y + (h - 18) / 2, width, height: 18, boxSizing: "border-box", touchAction: "none",
          border: `1px solid ${color}`, borderRadius: 4, overflow: "hidden", zIndex: 3, cursor: "grab", opacity: dimOf(it.id), boxShadow: ringOf(it.id) }}>
        <div style={{ position: "absolute", inset: 0, background: color, opacity: STATUS[st].track }}/>
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${it.progress}%`, background: color }}/>
        <div data-drag={`${it.id}|start`} style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: Math.max(3, Math.min(7, width / 3)), cursor: "ew-resize", zIndex: 2 }}/>
        <div data-drag={`${it.id}|end`} style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: Math.max(3, Math.min(7, width / 3)), cursor: "ew-resize", zIndex: 2 }}/>
      </div>
    );
  });

  // 相依箭頭：FS，從前置右端到後續左端；違反時紅色。畫在 bar 底下（zIndex 2），不攔截滑鼠事件
  const place = new Map(itemRows.filter((x) => !x.row.item.derived && x.row.start && x.row.end).map((x) => [x.row.item.id, x]));
  const arrows = depEval.filter((e) => e.status !== "unknown" && place.has(e.dep.pred) && place.has(e.dep.succ)).map((e) => {
    const p = place.get(e.dep.pred), s = place.get(e.dep.succ);
    const pMs = p.row.item.kind === "milestone", sMs = s.row.item.kind === "milestone";
    const x1 = pMs ? dayIndex(range, p.row.end) * px + px / 2 + 9 : (dayIndex(range, p.row.end) + 1) * px;
    const x2 = sMs ? dayIndex(range, s.row.start) * px + px / 2 - 9 : dayIndex(range, s.row.start) * px;
    const pts = routeFS({ x1, y1: p.y + p.h / 2, x2, y2: s.y + s.h / 2, rowH: ROW_H, gap: Math.min(10, Math.max(4, px * 0.45)) });
    const bad = e.status === "violated";
    const inImp = !!impact?.edgeIds.has(e.dep.id);
    const c = bad ? "var(--red)" : inImp ? "var(--accent)" : "var(--text-mid)";
    const last = pts[pts.length - 1];
    return (
      <g key={e.dep.id} style={{ opacity: impact ? (inImp ? 1 : 0.15) : bad ? 1 : 0.75 }}>
        <path d={toPath(pts)} fill="none" strokeWidth={bad || inImp ? 1.7 : 1.2} strokeLinejoin="round" style={{ stroke: c }}/>
        <polygon points={arrowHead(last[0], last[1])} style={{ fill: c }}/>
      </g>
    );
  });

  // 影響分析：逾期任務假設今天完成後，延後項目的預計位置（虛線外框，不攔截滑鼠）
  const ghosts = !impact ? [] : impact.moves.flatMap((m) => {
    const pl = place.get(m.id);
    if (!pl) return [];
    const i0 = dayIndex(range, m.to.start), i1 = dayIndex(range, m.to.end);
    if (i0 >= range.days) return [];
    const common = { position: "absolute", pointerEvents: "none", zIndex: 3, boxSizing: "border-box", border: "1.5px dashed var(--accent)", background: "var(--accent-light)" };
    if (m.kind === "milestone") {
      return [<div key={`gh${m.id}`} style={{ ...common, left: i0 * px + px / 2 - 7, top: pl.y + (pl.h - 14) / 2, width: 14, height: 14, transform: "rotate(45deg)", borderRadius: 2 }}/>];
    }
    return [<div key={`gh${m.id}`} style={{ ...common, left: i0 * px, top: pl.y + (pl.h - 18) / 2, width: Math.max(px, (Math.min(i1, range.days - 1) - i0 + 1) * px), height: 18, borderRadius: 4 }}/>];
  });

  // 拖曳中：在項目旁邊顯示新日期與工作日數
  let dragChip = null;
  if (dragging && preview) {
    const x = itemRows.find((r) => r.row.item.id === dragging.id);
    if (x && x.row.start && x.row.end) {
      const { row, y, h } = x;
      const ms = row.item.kind === "milestone";
      const wd = ms ? null : workdaysBetween(row.start, row.end, calendar);
      const text = `${fmt(row.start)}${row.end !== row.start ? `–${fmt(row.end)}` : ""}${wd != null ? ` · ${wd} 工作日` : ""}${row.item.kind === "phase" && preview.size > 1 ? ` · 連同 ${preview.size - (preview.has(row.item.id) ? 1 : 0)} 個項目` : ""}`;
      const left = ms ? dayIndex(range, row.end) * px + px / 2 + 16 : (dayIndex(range, row.end) + 1) * px + 8;
      dragChip = (
        <div style={{ position: "absolute", left, top: y + h / 2 - 11, zIndex: 6, pointerEvents: "none", whiteSpace: "nowrap", fontFamily: mono, fontSize: 11,
          padding: "3px 8px", borderRadius: 6, background: "var(--text)", color: "var(--surface)" }}>{text}</div>
      );
    }
  }

  // 拖曳用事件委派：bar 只標 data-drag="id|mode"，由外層統一處理（handle 在 bar 裡面，closest 會先找到 handle）
  const onBodyDown = (e) => {
    const t = e.target.closest?.("[data-drag]");
    if (!t || selection) return;
    const [id, mode] = t.dataset.drag.split("|");
    const r = itemRows.find((x) => x.row.item.id === id);
    if (r) beginDrag(e, r.row, mode);
  };
  const body = (
    <div onPointerDown={onBodyDown} onClick={(e) => { if (impactId && !e.target.closest?.("[data-drag]")) setImpactId(null); }} style={{ position: "relative", height: bodyH }}>
      {shade}
      {model.map((x, i) => (
        <div key={i} style={{ position: "absolute", left: 0, right: 0, top: x.y, height: x.h, boxSizing: "border-box",
          borderBottom: "1px solid var(--border)", background: x.type === "group" ? "var(--surface-raised)" : "transparent", opacity: x.type === "group" ? 0.7 : 1 }}/>
      ))}
      {hl && (
        <div aria-hidden="true" style={{ position: "absolute", left: hl.from * px, width: hl.len * px, top: 0, bottom: 0, pointerEvents: "none",
          background: "var(--accent)", opacity: 0.12, boxShadow: "inset 1px 0 0 var(--accent), inset -1px 0 0 var(--accent)" }}/>
      )}
      {arrows.length > 0 && (
        <svg width={totalW} height={bodyH} aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none", zIndex: 2, overflow: "visible" }}>{arrows}</svg>
      )}
      {bars}
      {ghosts}
      {dragChip}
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
            點一下編輯，拖曳移動、拖兩端調整長度；專案資訊的日期為唯讀；點表頭的日／週／月可高亮該期間
            {regionLabel && <span> · 工作日曆：{regionLabel}</span>}
          </p>
          {bl.status === "ready" && (bl.template || bl.latest) && (
            <p style={{ fontSize: 12, color: "var(--text-subtle)", margin: "4px 0 0" }}>
              {bl.template && <span>範本：{bl.template.template_id} v{bl.template.template_version}（{fmtTime(bl.template.created_at)} 套用）</span>}
              {bl.template && bl.latest && " · "}
              {bl.latest && <span title={bl.latest.reason || ""}>基準線：{fmtTime(bl.latest.created_at)}{bl.latest.kind === "auto" ? "（自動）" : "（手動重存）"}{bl.count > 1 ? `，共 ${bl.count} 份` : ""}</span>}
            </p>
          )}
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button onClick={() => setApplyingTpl(true)} disabled={cal.status !== "ready" || dep.status !== "ready"} title="依產品套用標準時程範本"
          style={{ background: "var(--surface)", color: "var(--text-mid)", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 16px", fontSize: 13,
            cursor: cal.status === "ready" && dep.status === "ready" ? "pointer" : "default", opacity: cal.status === "ready" && dep.status === "ready" ? 1 : 0.5, fontFamily: "inherit" }}>套用範本</button>
        {bl.status === "ready" && hasItems && (
          <button onClick={() => setRebaselining(true)} title="把目前的時程存成新的計畫基準（要寫理由）"
            style={{ background: "var(--surface)", color: "var(--text-mid)", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 16px", fontSize: 13,
              cursor: "pointer", fontFamily: "inherit" }}>重存基準線</button>
        )}
        {hasItems && (taskRows.length > 0) && (
          <button onClick={() => { setImpactId(null); setSelection(selection ? null : new Set()); }} disabled={dep.status !== "ready"} aria-pressed={!!selection}
            title="勾選多個項目一次刪除"
            style={{ background: selection ? "var(--accent-light)" : "var(--surface)", color: selection ? "var(--accent-text)" : "var(--text-mid)", border: `1px solid ${selection ? "var(--accent)" : "var(--border)"}`,
              borderRadius: 8, padding: "8px 16px", fontSize: 13, cursor: dep.status === "ready" ? "pointer" : "default", opacity: dep.status === "ready" ? 1 : 0.5, fontFamily: "inherit" }}>批次刪除</button>
        )}
        <button onClick={() => setExporting(true)} disabled={cal.status === "loading" || !hasItems}
          style={{ background: "var(--surface)", color: "var(--text-mid)", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 16px", fontSize: 13,
            cursor: cal.status === "loading" || !hasItems ? "default" : "pointer", opacity: cal.status === "loading" || !hasItems ? 0.5 : 1, fontFamily: "inherit" }}>匯出</button>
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
          background: "var(--amber-light)", color: "var(--amber)", border: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ flex: 1, minWidth: 0 }}>⚠ {w}</span>
          {nViolated > 0 && w.includes("最早可開始日") && (
            <button type="button" onClick={fixViolations}
              style={{ flexShrink: 0, padding: "4px 12px", borderRadius: 6, fontSize: 12, fontFamily: "inherit", cursor: "pointer", border: "1px solid var(--amber)", background: "transparent", color: "var(--amber)" }}>預覽並順延</button>
          )}
        </div>
      ))}

      {selection && (
        <div style={{ marginBottom: 10, display: "flex", alignItems: "center", gap: 10, padding: "6px 8px 6px 12px", border: "1px solid var(--accent)", borderRadius: 10, background: "var(--surface-raised)", fontSize: 12, color: "var(--text-mid)" }}>
          <span style={{ flex: 1, minWidth: 0 }}>已勾選 {expandSelection(items, selection).size} 項 · 勾階段會連同底下任務</span>
          <button type="button" onClick={() => setSelection(null)}
            style={{ padding: "4px 12px", borderRadius: 6, fontSize: 12, fontFamily: "inherit", cursor: "pointer", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text-mid)" }}>取消</button>
          <button type="button" disabled={!selection.size} onClick={previewBatchDelete}
            style={{ padding: "4px 12px", borderRadius: 6, fontSize: 12, fontFamily: "inherit", cursor: selection.size ? "pointer" : "default", opacity: selection.size ? 1 : 0.5, border: "1px solid var(--red)", background: "transparent", color: "var(--red)" }}>預覽並刪除…</button>
        </div>
      )}

      {impact && (
        <div style={{ marginBottom: 10, border: "1px solid var(--border)", borderRadius: 10, background: "var(--surface-raised)", fontSize: 12, color: "var(--text-mid)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 8px 6px 12px" }}>
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              <b style={{ fontWeight: 500, color: "var(--text)" }}>「{impact.name}」</b>下游 {impact.downstream.size} 項
              {impact.error === "cycle" ? " · 相依資料有循環，無法計算延後"
                : impact.overdue
                  ? (impact.moves.length ? ` · 已逾期，假設今天完成：${impact.moves.length} 項延後，最多 +${impact.maxShift} 個工作日` : " · 已逾期，假設今天完成：下游不受影響")
                  : " · 未逾期，下游不會因它延後"}
            </span>
            {(impact.moves.length > 0 || impact.keptDone.length > 0) && (
              <button type="button" aria-expanded={impactOpen} onClick={() => setImpactOpen((v) => !v)}
                style={{ flexShrink: 0, padding: "3px 10px", borderRadius: 6, fontSize: 12, fontFamily: "inherit", cursor: "pointer", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text-mid)" }}>{impactOpen ? "收合" : "展開"}</button>
            )}
            <button type="button" aria-label="取消選取" onClick={() => setImpactId(null)}
              style={{ flexShrink: 0, width: 24, height: 24, padding: 0, borderRadius: 6, fontSize: 13, lineHeight: 1, fontFamily: "inherit", cursor: "pointer", border: "none", background: "transparent", color: "var(--text-subtle)" }}>✕</button>
          </div>
          {impactOpen && (
            <div style={{ maxHeight: 188, overflowY: "auto", borderTop: "1px solid var(--border)", padding: "4px 12px 8px" }}>
              {impact.moves.map((m) => (
                <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "5px 0", fontSize: 12 }}>
                  <span style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--text)" }} title={m.name}>{m.name}</span>
                  <span style={{ flexShrink: 0, fontFamily: mono, fontSize: 11, color: "var(--text-subtle)" }}>{fmtRange(m.from.start, m.from.end)}</span>
                  <span aria-hidden style={{ flexShrink: 0, color: "var(--text-subtle)" }}>→</span>
                  <span style={{ flexShrink: 0, fontFamily: mono, fontSize: 11, color: "var(--text)" }}>{fmtRange(m.to.start, m.to.end)}</span>
                  <span style={{ flexShrink: 0, width: 62, textAlign: "right", color: "var(--accent-text)" }}>+{m.shiftWd} 工作日</span>
                </div>
              ))}
              {impact.keptDone.length > 0 && (
                <div style={{ paddingTop: 6, fontSize: 11, color: "var(--text-subtle)", lineHeight: 1.7 }}>
                  已完成、日期不會動：{impact.keptDone.map((k) => `「${k.name}」`).join("、")}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {cal.status === "loading" ? (
        <div style={{ ...glass, border: "1px solid var(--border)", borderRadius: 12, padding: "40px 0", textAlign: "center", fontSize: 13, color: "var(--text-mid)" }}>載入工作日曆…</div>
      ) : itemRows.length === 0 ? (
        <div style={{ ...glass, border: "1px solid var(--border)", borderRadius: 12, padding: "48px 24px", textAlign: "center", fontSize: 13, color: "var(--text-mid)", lineHeight: 1.8 }}>
          這個專案還沒有任何任務或日期。<br/>按「套用範本」帶入標準時程，或按「＋ 新增項目」自己排，也可以在「專案資訊」填上線日。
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
          {depRows.length > 0 && legendItem(<span style={{ width: 18, height: 0, borderTop: "1.5px solid var(--text-mid)", display: "inline-block" }}/>, "相依（前置 → 後續）")}
          {nViolated > 0 && legendItem(<span style={{ width: 18, height: 0, borderTop: "2px solid var(--red)", display: "inline-block" }}/>, "違反相依")}
          {impact && impact.moves.length > 0 && legendItem(<span style={{ width: 18, height: 8, border: "1.5px dashed var(--accent)", background: "var(--accent-light)", borderRadius: 3, display: "inline-block", boxSizing: "border-box" }}/>, "假設今天完成後的預計位置")}
          {showShade && legendItem(<span style={{ width: 14, height: 10, background: "var(--text)", opacity: 0.1, display: "inline-block", borderRadius: 2 }}/>, "週末／假日")}
          {legendItem(<span style={{ width: 2, height: 12, background: "var(--red)", display: "inline-block" }}/>, "今天")}
          {hl && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--accent)", background: "var(--accent-light)",
              border: "1px solid var(--accent)", borderRadius: 12, padding: "2px 4px 2px 10px" }}>
              高亮 {spanLabel(range, hl)} · {hlCount} 個項目進行中
              <button onClick={() => setHlSel({ key: projectId, span: null })} aria-label="取消高亮"
                style={{ border: "none", background: "transparent", color: "var(--accent)", cursor: "pointer", fontSize: 12, lineHeight: 1, padding: "2px 6px", fontFamily: "inherit" }}>✕</button>
            </span>
          )}
        </div>
      )}
      {toast && createPortal(
        <div role="status" style={{ position: "fixed", left: "50%", bottom: 28, transform: "translateX(-50%)", zIndex: 20500, display: "flex", alignItems: "center", gap: 14,
          padding: "10px 12px 10px 16px", borderRadius: 10, fontSize: 13, boxSizing: "border-box", maxWidth: "calc(100vw - 32px)",
          fontFamily: "'Noto Sans TC','Inter',sans-serif", boxShadow: "0 8px 28px rgba(0,0,0,0.22)",
          // 跟著主題走：一般提示用面板底色＋邊框（與編輯視窗相同），錯誤用紅色
          background: toast.tone === "error" ? "var(--red)" : "var(--surface)", color: toast.tone === "error" ? "#fff" : "var(--text)",
          border: `1px solid ${toast.tone === "error" ? "var(--red)" : "var(--border)"}` }}>
          <span>{toast.msg}</span>
          {toast.undo && (
            <button onClick={() => { const u = toast.undo; setToast(null); u(); }}
              style={{ background: "var(--accent)", border: "1px solid var(--accent)", color: "var(--on-accent)", borderRadius: 6, padding: "3px 12px", fontSize: 12, fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>復原</button>
          )}
        </div>,
        document.body,
      )}
      {shiftAsk && (
        <ShiftPreview heading={shiftAsk.heading} summary={shiftAsk.summary} moves={shiftAsk.moves} keptDone={shiftAsk.keptDone}
          allowOnly={shiftAsk.allowOnly} onlyLabel={shiftAsk.onlyLabel} cancelLabel={shiftAsk.cancelLabel} fmt={fmt} useEsc={useEsc} onChoose={chooseShift}/>
      )}
      {applyingTpl && (
        <TemplateDialog templates={TEMPLATES} db={db} projectId={projectId} info={info} items={items} cal={calendar} today={today} fmt={fmt}
          useEsc={useEsc} onApplied={templateApplied} onClose={() => setApplyingTpl(false)}/>
      )}
      {rebaselining && (
        <BaselineDialog latest={bl.latest} fmtTime={fmtTime} useEsc={useEsc} onClose={() => setRebaselining(false)}
          onSave={async (reason) => { await recordBaseline({ kind: "manual", reason, tasks }); setRebaselining(false); showToast({ msg: "已存成新的基準線" }); }}/>
      )}
      {deletePlan && (
        <BatchDeleteDialog plan={deletePlan} nameOf={(id) => itemName.get(id) ?? "（未命名）"} useEsc={useEsc}
          onConfirm={confirmBatchDelete} onClose={() => setDeletePlan(null)}/>
      )}
      {exporting && (
        <ExportDialog hotelName={info?.name} items={items} deps={depRows} cal={calendar} today={today} useEsc={useEsc} onClose={() => setExporting(false)}/>
      )}
      {editor && (
        <TaskEditor key={editor.form.id || "new"} mode={editor.mode} initial={editor.form} items={items} cal={calendar} useEsc={useEsc}
          deps={depRows} depsStatus={dep.status}
          childCount={editingId ? items.filter((i) => i.parentId === editingId).length : 0}
          canMoveUp={editingId ? moveSibling(items, editingId, -1).length > 0 : false}
          canMoveDown={editingId ? moveSibling(items, editingId, 1).length > 0 : false}
          onSave={saveForm} onDelete={deleteCurrent} onMove={moveCurrent} onClose={() => setEditor(null)}/>
      )}
    </div>
  );
}
