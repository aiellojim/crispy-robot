// 自動存檔佇列（2026-12-22）。目的：畫面上的「已儲存」一定代表資料庫真的收到了。
//   - 專案欄位：停止輸入 0.8 秒後寫入；checklist 勾選：立刻寫入。
//   - 寫入失敗：內容留在佇列、狀態變「未儲存」，依 3／10／30 秒自動重試，恢復連線時也會立刻重試。
//   - 還有沒寫完的內容時關分頁：先送出，並由瀏覽器詢問是否離開。
import { useCallback, useEffect, useRef, useState } from "react";
const DELAY = 800, RETRY = [3000, 10000, 30000];

export function useSaveQueue({ persistProject, persistCheck }) {
  const [saveStates, setSaveStates] = useState({}); // { [專案 id]: "saving" | "saved" | "error" }
  const q = useRef(new Map()); // id → { project, checks: Map, timer, busy, fails }
  const flushRef = useRef(null);
  const mark = useCallback((id, v) => setSaveStates((s) => (s[id] === v ? s : { ...s, [id]: v })), []);
  const entry = (id) => { if (!q.current.has(id)) q.current.set(id, { project: null, checks: new Map(), timer: 0, busy: false, fails: 0 }); return q.current.get(id); };
  const later = useCallback((id, ms) => { const e = q.current.get(id); if (!e) return; clearTimeout(e.timer); e.timer = setTimeout(() => flushRef.current(id), ms); }, []);

  const flush = useCallback(async (id) => {
    const e = q.current.get(id);
    if (!e || e.busy || (!e.project && !e.checks.size)) return;
    clearTimeout(e.timer);
    e.busy = true; mark(id, "saving");
    const project = e.project, checks = [...e.checks]; // 送出期間使用者可能又改了，只清掉這次送的
    try {
      for (const [k, c] of checks) { await persistCheck(id, c.field, c.key, c.value); if (e.checks.get(k) === c) e.checks.delete(k); }
      if (project) { await persistProject(project); if (e.project === project) e.project = null; }
      e.fails = 0; e.busy = false;
      if (q.current.get(id) !== e) return; // 專案已被刪除
      if (e.project || e.checks.size) { later(id, DELAY); return; }
      mark(id, "saved");
      e.timer = setTimeout(() => mark(id, undefined), 2500);
    } catch (err) {
      e.busy = false;
      if (q.current.get(id) !== e) return;
      console.error("[存檔失敗，稍後重試]", err);
      mark(id, "error");
      later(id, RETRY[Math.min(e.fails++, RETRY.length - 1)]);
    }
  }, [persistProject, persistCheck, mark, later]);
  useEffect(() => { flushRef.current = flush; }, [flush]);

  const queueProject = useCallback((project) => { entry(project.id).project = project; mark(project.id, "saving"); later(project.id, DELAY); }, [mark, later]);
  const queueCheck = useCallback((id, field, key, value) => { entry(id).checks.set(`${field}|${key}`, { field, key, value }); flushRef.current(id); }, []);
  const dropProject = useCallback((id) => { const e = q.current.get(id); if (e) { clearTimeout(e.timer); q.current.delete(id); } }, []);
  const retryNow = useCallback(() => { for (const id of q.current.keys()) flushRef.current(id); }, []);

  useEffect(() => {
    const leave = (ev) => {
      if (![...q.current.values()].some((e) => e.project || e.checks.size || e.busy)) return;
      retryNow(); ev.preventDefault(); ev.returnValue = "";
    };
    const hide = () => { if (document.visibilityState === "hidden") retryNow(); };
    window.addEventListener("beforeunload", leave); window.addEventListener("online", retryNow); document.addEventListener("visibilitychange", hide);
    return () => { window.removeEventListener("beforeunload", leave); window.removeEventListener("online", retryNow); document.removeEventListener("visibilitychange", hide); };
  }, [retryNow]);
  return { queueProject, queueCheck, dropProject, retryNow, saveStates };
}
