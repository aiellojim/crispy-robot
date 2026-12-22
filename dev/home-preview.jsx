/* eslint-disable react-refresh/only-export-components */
// 新版首頁的假資料檢查頁（2026-12-17）。正式 App 要 Email 登入，preview 上無法用真資料自動檢查，
// 所以這頁用同一個 HomeV2／HomeV1 元件、同一份健康度規則，套假資料畫出來。
// 只在 Vercel preview（VERCEL_ENV=preview）或本機 npm run dev 時存在，production build 不會包進去（見 vite.config.js）。
// 用法：preview 網址後面加 /dev/home-preview.html；本機 npm run dev 後開 http://localhost:5173/dev/home-preview.html
import { useState, useMemo, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { HomeV1, HomeV2, HomeV3 } from "../src/hotel-project-dashboard.jsx";
import { useUiVersion } from "../src/home/uiVersion.js";
import { healthOfProject } from "../src/health/fromProject.js";
import { localTodayIso } from "../src/schedule/layout.js";
import { addDays } from "../src/home/homeData.js";
import { BASIC_ITEMS, FAQ_ITEMS, TMSP_ITEM } from "../supabase/functions/_shared/checklist.js";

const today = localTodayIso();
const d = (n) => (n === null ? "" : addDays(today, n));
const ALL = (keys) => Object.fromEntries(keys.map((k) => [k, true]));
const SOME = (keys, frac) => ALL(keys.slice(0, Math.round(keys.length * frac)));

let seq = 0;
function P(name, region, pic, products, { launch = null, b1 = null, b2 = null, done = false, prog = 0.3, created = -40, tasks = [], regionOther = "" } = {}) {
  seq += 1;
  return {
    id: `demo-${seq}`,
    createdAt: new Date(Date.parse(d(created) + "T02:00:00Z")).toISOString(),
    updatedAt: new Date().toISOString(),
    info: { name, hotelId: String(1000 + seq), address: "", region, regionOther, products, integrations: [], launchDate: d(launch), batch1Deadline: d(b1), batch2Deadline: d(b2), pic, jiraEpic: "" },
    basicChecked: done ? { [TMSP_ITEM]: true } : SOME(BASIC_ITEMS, prog), faqChecked: done ? {} : SOME(FAQ_ITEMS, prog), batch2Checked: {},
    tasks: tasks.map((t, i) => ({ id: `demo-${seq}-t${i}`, type: t.type || "task", name: t.name, completed: false,
      deadline: t.deadline != null ? d(t.deadline) : null, period_start: t.start != null ? d(t.start) : null, period_end: t.end != null ? d(t.end) : null,
      waiting_on: t.waitingOn || null, waiting_since: t.since != null ? d(t.since) : null })),
  };
}

const PROJECTS = [
  P("示範｜港灣飯店", "台灣", "MarkChen", ["AVA", "ACA"], { launch: 9, b1: 2, b2: 20, tasks: [{ name: "房型資料", start: -20, end: 10, waitingOn: "hotel", since: -16 }] }),
  P("示範｜山嵐酒店", "台灣", "AlanFang", ["AVA"], { launch: 25, b1: 5, b2: 30, prog: 0.7 }),
  P("示範｜河岸旅館", "台灣", "MarkChen", ["ACA"], { launch: 40, b1: -9, b2: 25, created: -3 }),
  P("示範｜城市商旅", "台灣", "Jim", ["AVA", "GW"], { launch: 3, b1: -2, tasks: [{ type: "deadline", name: "UAT 驗收", deadline: 4 }] }),
  P("示範｜森林度假村", "台灣", "AlanFang", ["TMSP"], { launch: -20, b1: -40, done: true }),
  P("示範｜櫻花溫泉", "日本", "Jim", ["AVA", "AVT"], { launch: 18, b1: 6, b2: 26, tasks: [{ name: "FAQ 翻譯", start: -14, end: 8, waitingOn: "vendor", since: -9 }] }),
  P("示範｜京都町屋", "日本", "MarkChen", ["ACA"], { launch: 60, b1: 30, b2: 50, prog: 0.1 }),
  P("示範｜灣岸飯店", "新加坡", "AlanFang", ["AVA", "ACA", "KMS"], { launch: 12, b1: 1, b2: 15 }),
  P("示範｜熱帶花園", "印尼", "Jim", ["AVA"], { launch: 27, b1: 14, b2: 24, created: -5 }),
  P("示範｜雙子塔酒店", "馬來西亞", "MarkChen", ["GW"], { launch: 45, b1: 20, b2: 40 }),
  P("示範｜海岸莊園", "澳洲", "AlanFang", ["AVA", "SiteChat"], { launch: 33, b1: 10, b2: 31, tasks: [{ name: "PMS 介接", start: -12, end: 6, waitingOn: "client", since: -7 }] }),
  P("示範｜沙漠綠洲", "美國", "Jim", ["XViewer"], { launch: null, b1: null }),
  P("示範｜湄南河畔", "其他", "MarkChen", ["AVA"], { launch: 20, b1: 8, b2: 18, regionOther: "泰國" }),
];

function Preview() {
  const [, setUi] = useUiVersion();
  const [ver, setVer] = useState("v3"); // 三版對照只在這頁有；正式 App 的切換仍是新版／舊版
  useEffect(() => { setUi(ver === "v1" ? "old" : "new"); document.documentElement.dataset.canvas = ver === "v2" ? "contour" : ""; }, [ver, setUi]);
  const [theme, setTheme] = useState("light");
  const [me, setMe] = useState("Jim");
  useEffect(() => { document.documentElement.setAttribute("data-theme", theme); }, [theme]);
  const healthById = useMemo(() => Object.fromEntries(PROJECTS.map((p) => [p.id, healthOfProject(p, { today })])), []);
  const [msg, setMsg] = useState("");
  const say = (m) => { setMsg(m); setTimeout(() => setMsg(""), 2200); };
  const open = (id) => say(`正式版會開啟「${PROJECTS.find((p) => p.id === id)?.info.name}」的專案頁`);
  const btn = { border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", borderRadius: 8, padding: "6px 10px", fontFamily: "inherit", fontSize: 12, cursor: "pointer" };
  return (
    <div>
      <div data-app-header style={{ position: "sticky", top: 0, zIndex: 10, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "10px 16px",
        background: "var(--surface)", borderBottom: "1px solid var(--border)", fontSize: 12, color: "var(--text-mid)" }}>
        <b style={{ color: "var(--accent-text)" }}>預覽專用假資料</b>
        <span>不是正式資料；正式版請登入 preview 首頁看。</span>
        <span style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {[["v3", "這次改版"], ["v2", "上一版"], ["v1", "舊版"]].map(([k, l]) => (
            <button key={k} aria-pressed={ver === k} onClick={() => setVer(k)} style={{ ...btn, ...(ver === k ? { borderColor: "var(--accent)", color: "var(--accent-text)", fontWeight: 600 } : null) }}>{l}</button>
          ))}
          <button style={btn} onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}>{theme === "light" ? "切深色" : "切淺色"}</button>
          <button style={btn} onClick={() => setMe((m) => (m ? "" : "Jim"))}>{me ? "登入者：Jim" : "登入者：無專案"}</button>
        </span>
      </div>
      {(() => { const H = { v1: HomeV1, v2: HomeV2, v3: HomeV3 }[ver];
        return <H key={ver} projects={PROJECTS} healthById={healthById} meName={me} onOpen={open} onDelete={() => {}} onOpenNotif={() => say("會開啟通知設定")}/>; })()}
      {msg && <div role="status" style={{ position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)", zIndex: 99, background: "var(--text)", color: "var(--bg)", borderRadius: 8, padding: "10px 16px", fontSize: 13 }}>{msg}</div>}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<Preview/>);
