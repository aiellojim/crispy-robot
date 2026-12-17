// 新版首頁（2026-12-17 Jim 定案的版型，先上 preview）：
//   上：精簡 KPI 列（可點，跟舊版一樣切換篩選）
//   中左：需要處理（紅黃燈＋卡在等誰＋7 天內到期，依急迫度；我的／全部）＋接下來 4 週上線（同一張卡）
//   中右：地區分布，地球自己一張卡（程式版，lazy；手機、減少動態效果、沒有 WebGL 時只留地區清單）
//   下：專案列表，預設卡片（沿用舊版 ProjectCard，外觀與點擊路徑不變），可切成表格（表頭可排序、可篩選）
// 這個檔案不 import hotel-project-dashboard.jsx（避免循環），共用的元件與常數由 kit prop 傳進來。
import { useState, useMemo, useEffect, lazy, Suspense, Fragment } from "react";
import { kpis, needsList, upcomingLaunches, regionSummary, sortProjects, regionOf, isMineBy, isOverdueOn, isSoonOn } from "./homeData.js";
import { COUNTRY_COORDS } from "./countryCoords.js";

const ProjectGlobe = lazy(() => import("./ProjectGlobe.jsx"));
const GLOBE_H = 340; // 地區分布卡裡地球區的最低高度；卡片變高時地球區跟著撐滿，不留上下空白

// 目前是深色還是淺色：html[data-theme] 一改（ThemeToggle）或系統主題一變就重新判斷。
// 之前直接在 render 時呼叫 isDarkTheme()，但 data-theme 是在 App 的 useEffect 才寫上去，首頁不會因此重畫，
// 地球就停在舊顏色，直到點篩選讓首頁重畫才換色（Jim 12-17 回報）。
function useThemeDark(isDarkTheme) {
  const [dark, setDark] = useState(isDarkTheme);
  useEffect(() => {
    const sync = () => setDark(isDarkTheme());
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    mq?.addEventListener?.("change", sync);
    return () => { mo.disconnect(); mq?.removeEventListener?.("change", sync); };
  }, [isDarkTheme]);
  return dark;
}

const LEVEL = {
  red: { label: "紅燈", dot: "#E5484D", fg: "var(--red)", bg: "var(--red-subtle)" },
  yellow: { label: "黃燈", dot: "#F5A524", fg: "var(--amber)", bg: "var(--amber-subtle)" },
  green: { label: "綠燈", dot: "#30A46C", fg: "var(--green)", bg: "var(--green-light)" },
};

const CSS = `
  .hv2-two { display:grid; grid-template-columns:minmax(0,1.5fr) minmax(0,1fr); gap:16px; margin-bottom:20px; }
  .hv2-kpi { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:16px; }
  .hv2-row:hover { background: var(--surface-raised) !important; }
  .hv2-th { cursor:pointer; user-select:none; white-space:nowrap; }
  .hv2-th:hover { color: var(--text) !important; }
  .hv2-tr { cursor:pointer; }
  .hv2-tr:hover td { background: var(--surface-raised); }
  .hv2-pad { padding:24px 40px 80px; }
  @media (max-width: 760px) {
    .hv2-two { grid-template-columns:minmax(0,1fr); }
    .hv2-kpi { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .hv2-pad { padding:16px 14px 72px; }
    .hv2-hide-sm { display:none; }
    .hv2-name { max-width:40vw !important; }
  }
`;

const useMedia = (q) => {
  const get = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(q).matches : false);
  const [m, setM] = useState(get);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, [q]);
  return m;
};
const hasWebGL = () => {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
};
const usePref = (key, init) => {
  const [v, setV] = useState(() => { try { return localStorage.getItem(key) || init; } catch { return init; } });
  useEffect(() => { try { localStorage.setItem(key, v); } catch { /* ignore */ } }, [key, v]);
  return [v, setV];
};

const SORT_PRESETS = [
  { value: "created:-1", label: "新增時間（最新）" },
  { value: "created:1", label: "新增時間（最舊）" },
  { value: "launch:1", label: "上線日期（最近）" },
  { value: "launch:-1", label: "上線日期（最遠）" },
  { value: "health:-1", label: "健康度（紅燈優先）" },
];
const COLS = [
  { key: "name", label: "專案" },
  { key: "health", label: "健康度" },
  { key: "region", label: "地區", sm: true },
  { key: null, label: "產品", sm: true },
  { key: "pic", label: "PIC" },
  { key: "launch", label: "上線日" },
  { key: "pct", label: "完成度" },
];

const Seg = ({ value, onChange, options }) => (
  <div role="group" style={{ display: "inline-flex", background: "var(--surface-raised)", border: "1px solid var(--border)", borderRadius: 8, padding: 2, gap: 2 }}>
    {options.map((o) => {
      const on = o.value === value;
      return (
        <button key={o.value} onClick={() => onChange(o.value)} aria-pressed={on}
          style={{ border: "none", borderRadius: 6, padding: "4px 10px", fontSize: 12, fontFamily: "inherit", cursor: "pointer",
            background: on ? "var(--surface)" : "transparent", color: on ? "var(--text)" : "var(--text-subtle)",
            fontWeight: on ? 600 : 400, boxShadow: on ? "var(--shadow-sm)" : "none" }}>{o.label}</button>
      );
    })}
  </div>
);

export default function HomePageV2({ projects, healthById = {}, meName, onOpen, onOpenNotif, renderCard, kit, today }) {
  const { Ico, FilterSelect, GLASS, RIM, baseInput, calcPct, PRODUCTS, PIC_OPTIONS, PRODUCT_COLORS, waitingOnLabel, kbd, isDarkTheme, MiniBar } = kit;
  const [search, setSearch] = useState("");
  const [regionFilter, setRegionFilter] = useState("all");
  const [productFilter, setProductFilter] = useState("all");
  const [picFilter, setPicFilter] = useState("all");
  const [kpiFilter, setKpiFilter] = useState(null); // "overdue" | "soon" | "done" | null
  const [sort, setSort] = useState("created:-1");
  const [view, setView] = usePref("hotel-dash-home-view-v2", "cards"); // 預設卡片（Jim 12-17：跟舊版過渡順一點）；換 key 讓之前存的「表格」不會蓋掉新預設
  const [needScope, setNeedScope] = useState(null);
  const [needExpanded, setNeedExpanded] = useState(false);

  const wide = useMedia("(min-width: 761px)");
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const [webgl] = useState(hasWebGL);
  const showGlobe = wide && !reduced && webgl;
  const dark = useThemeDark(isDarkTheme);

  const isMine = useMemo(() => isMineBy(meName), [meName]);
  const pctOf = calcPct;
  const k = useMemo(() => kpis(projects, { today, pctOf }), [projects, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const needsAll = useMemo(() => needsList(projects, { today, pctOf, healthById, waitingLabel: waitingOnLabel }), [projects, today, healthById]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasMine = projects.some(isMine);
  const scope = needScope || (hasMine ? "mine" : "all");
  const needs = scope === "mine" ? needsAll.filter((it) => isMine({ info: { pic: it.pic } })) : needsAll;
  const upcoming = useMemo(() => upcomingLaunches(projects, { today, healthById }), [projects, today, healthById]);
  const regions = useMemo(() => regionSummary(projects, { healthById }), [projects, healthById]);

  const regionOptions = useMemo(() => [{ value: "all", label: "所有地區" }, ...regions.map((r) => ({ value: r.region, label: r.region }))], [regions]);
  const picOptions = useMemo(() => {
    const s = new Set([...PIC_OPTIONS, ...projects.map((p) => p.info.pic).filter(Boolean)]);
    return [{ value: "all", label: "所有 PIC" }, ...Array.from(s).sort().map((p) => ({ value: p, label: p }))];
  }, [projects, PIC_OPTIONS]);
  const productOptions = [{ value: "all", label: "所有產品" }, ...PRODUCTS.map((p) => ({ value: p, label: p }))];

  const [sortKey, sortDirStr] = sort.split(":");
  const sortDir = +sortDirStr;
  const sortOptions = SORT_PRESETS.some((o) => o.value === sort)
    ? SORT_PRESETS
    : [...SORT_PRESETS, { value: sort, label: `${COLS.find((c) => c.key === sortKey)?.label || ""}（${sortDir > 0 ? "由小到大" : "由大到小"}）` }];
  const clickHeader = (key) => setSort((cur) => {
    const [ck, cd] = cur.split(":");
    const first = key === "health" || key === "pct" ? -1 : 1;
    return ck === key ? `${key}:${-cd}` : `${key}:${first}`;
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = projects.filter((p) => {
      const rd = regionOf(p);
      const hay = [p.info.name, rd, p.info.pic, ...(p.info.products || [])].join(" ").toLowerCase();
      const pct = calcPct(p);
      return (!q || hay.includes(q))
        && (regionFilter === "all" || rd === regionFilter)
        && (productFilter === "all" || (p.info.products || []).includes(productFilter))
        && (picFilter === "all" || p.info.pic === picFilter)
        && (kpiFilter !== "overdue" || isOverdueOn(p, today, pct))
        && (kpiFilter !== "soon" || isSoonOn(p, today))
        && (kpiFilter !== "done" || pct === 100);
    });
    const sorted = sortProjects(list, { key: sortKey, dir: sortDir, pctOf, healthById });
    if (!hasMine) return sorted;
    return [...sorted.filter(isMine), ...sorted.filter((p) => !isMine(p))];
  }, [projects, search, regionFilter, productFilter, picFilter, kpiFilter, sortKey, sortDir, healthById, today, isMine, hasMine]); // eslint-disable-line react-hooks/exhaustive-deps
  const mineCount = hasMine ? filtered.filter(isMine).length : 0;
  const showGroups = mineCount > 0 && mineCount < filtered.length;

  const panel = { ...GLASS, border: "1px solid var(--border)", boxShadow: RIM, borderRadius: 12 };
  const stats = [
    { id: null, label: "專案總數", ...k.total, color: "var(--accent)" },
    { id: "overdue", label: "逾期未完成", ...k.overdue, color: k.overdue.value > 0 ? "var(--red)" : "var(--green)" },
    { id: "soon", label: "即將上線", sub: "30 天內", ...k.soon, color: "var(--amber)" },
    { id: "done", label: "已完成資料", ...k.done, color: "var(--purple)" },
  ];

  const chip = (it) => {
    if (it.level === "red" || it.level === "yellow") return { text: LEVEL[it.level].label, fg: LEVEL[it.level].fg, bg: LEVEL[it.level].bg };
    const d = it.days;
    return { text: d === 0 ? "今天" : `${d} 天後`, fg: d <= 3 ? "var(--amber)" : "var(--text-mid)", bg: d <= 3 ? "var(--amber-subtle)" : "var(--surface-raised)" };
  };
  const NEED_LIMIT = 7;
  const NEED_ROW_H = 34; // 一列高度（padding 7×2 + 13px 字行高 + 1px 間距）

  const groupRow = (mine) => (
    <span style={{ fontSize: 12, fontWeight: 500, color: "var(--text-canvas)" }}>{mine ? `我負責的（${mineCount}）` : `其他人的專案（${filtered.length - mineCount}）`}</span>
  );

  return (
    <div className="hv2-pad" style={{ maxWidth: 1200, margin: "0 auto" }}>
      <style>{CSS}</style>

      {/* KPI */}
      <div className="hv2-kpi">
        {stats.map((s) => {
          const clickable = s.id && s.value > 0;
          const active = kpiFilter === s.id && s.id;
          return (
            <div key={s.label} className="lg-live" {...(clickable ? kbd(() => setKpiFilter((v) => (v === s.id ? null : s.id))) : {})} aria-pressed={clickable ? !!active : undefined}
              style={{ ...panel, padding: "12px 16px", cursor: clickable ? "pointer" : "default", border: `1px solid ${active ? s.color : "var(--border)"}`,
                boxShadow: active ? `0 0 0 3px color-mix(in srgb, ${s.color} 14%, transparent), ${RIM}` : RIM, transition: "border-color .2s, box-shadow .2s" }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontSize: 26, fontWeight: 500, color: s.color, fontFamily: "'DM Mono',monospace", letterSpacing: -1 }}>{s.value}</span>
                <span style={{ fontSize: 12, color: "var(--text-mid)" }}>{s.label}{s.sub ? <span style={{ color: "var(--text-subtle)" }}>（{s.sub}）</span> : null}</span>
                {active && <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--text-subtle)", whiteSpace: "nowrap" }}>點擊取消篩選</span>}
              </div>
            </div>
          );
        })}
      </div>

      <div className="hv2-two">
        {/* 需要處理 */}
        <section style={{ ...panel, padding: "14px 16px", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <Ico name={needs.length ? "warning" : "check"} size={15} color={needs.length ? "var(--amber)" : "var(--green)"}/>
            <span style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}>需要處理</span>
            <span style={{ fontSize: 12, color: "var(--text-subtle)" }}>{needs.length} 個專案</span>
            {hasMine && <span style={{ marginLeft: "auto" }}><Seg value={scope} onChange={setNeedScope} options={[{ value: "mine", label: "我的" }, { value: "all", label: "全部" }]}/></span>}
          </div>
          {needs.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--text-subtle)", padding: "10px 4px" }}>目前沒有紅黃燈，也沒有 7 天內到期的項目。</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column" }}>
            {/* 展開後在卡片內捲動，卡片高度不變（Jim 12-17：兩張卡同高，地球大小不跟著變） */}
            <div style={{ display: "flex", flexDirection: "column", gap: 1, ...(needExpanded ? { maxHeight: NEED_LIMIT * NEED_ROW_H, overflowY: "auto", overscrollBehavior: "contain" } : null) }}>
              {(needExpanded ? needs : needs.slice(0, NEED_LIMIT)).map((it, i) => {
                const c = chip(it);
                return (
                  <button key={it.projId + it.text + i} onClick={() => onOpen(it.projId)} className="hv2-row"
                    style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "7px 8px", borderRadius: 8,
                      border: "none", background: "transparent", cursor: "pointer", fontFamily: "inherit", minWidth: 0 }}>
                    <span style={{ fontSize: 12, fontWeight: 500, color: c.fg, background: c.bg, borderRadius: 4, padding: "1px 8px", minWidth: 54, textAlign: "center", flexShrink: 0 }}>{c.text}</span>
                    <span style={{ fontSize: 13, fontWeight: 500, color: "var(--text)", flexShrink: 0, maxWidth: "38%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.name}</span>
                    <span style={{ fontSize: 13, color: "var(--text-mid)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, flex: 1 }}>{it.text}{it.more ? `，另有 ${it.more} 項` : ""}</span>
                    {it.who && <span style={{ fontSize: 11, color: "var(--text-mid)", border: "1px solid var(--border-mid)", borderRadius: 10, padding: "1px 8px", flexShrink: 0 }}>等{it.who}</span>}
                    {scope === "all" && it.pic && <span className="hv2-hide-sm" style={{ fontSize: 11, color: "var(--text-subtle)", flexShrink: 0 }}>{it.pic}</span>}
                  </button>
                );
              })}
            </div>
              {needs.length > NEED_LIMIT && (
                <button onClick={() => setNeedExpanded((v) => !v)}
                  style={{ alignSelf: "flex-start", marginTop: 4, padding: "4px 8px", background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 12, color: "var(--accent-text)" }}>
                  {needExpanded ? "收合" : `展開其餘 ${needs.length - NEED_LIMIT} 項`}
                </button>
              )}
            </div>
          )}

          {/* 接下來 4 週（Jim 12-17：跟需要處理放同一張卡，地球自己一張） */}
          <div style={{ borderTop: "1px solid var(--border)", margin: "12px -16px 0", padding: "12px 16px 0", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Ico name="rocket" size={15} color="var(--amber)"/>
            <span style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}>接下來 4 週</span>
            <span style={{ fontSize: 12, color: "var(--text-subtle)" }}>{upcoming.length} 個上線</span>
          </div>
          <div style={{ position: "relative", height: 26, margin: "0 6px" }} aria-hidden="true">
            <div style={{ position: "absolute", left: 0, right: 0, top: 12, height: 2, borderRadius: 1, background: "var(--border)" }}/>
            {[0, 7, 14, 21, 28].map((d) => (
              <Fragment key={d}>
                <div style={{ position: "absolute", left: `${(d / 28) * 100}%`, top: 8, width: 1, height: 10, background: "var(--border-mid)" }}/>
                <div style={{ position: "absolute", left: `${(d / 28) * 100}%`, top: 18, transform: `translateX(${d === 0 ? "0" : d === 28 ? "-100%" : "-50%"})`, whiteSpace: "nowrap", fontSize: 10, color: "var(--text-subtle)", fontFamily: "'DM Mono',monospace" }}>{d === 0 ? "今天" : `+${d / 7}週`}</div>
              </Fragment>
            ))}
            {upcoming.map((u) => (
              <div key={u.projId} title={`${u.name} ${u.date}`}
                style={{ position: "absolute", left: `calc(${(u.days / 28) * 100}% - 5px)`, top: 8, width: 10, height: 10, borderRadius: "50%", background: LEVEL[u.level].dot, border: "2px solid var(--surface)" }}/>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 1, marginTop: 8 }}>
            {upcoming.length === 0 && <div style={{ fontSize: 13, color: "var(--text-subtle)" }}>4 週內沒有專案上線。</div>}
            {upcoming.slice(0, 5).map((u) => (
              <button key={u.projId} onClick={() => onOpen(u.projId)} className="hv2-row"
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 6px", border: "none", background: "transparent", borderRadius: 6, cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: LEVEL[u.level].dot, flexShrink: 0 }}/>
                <span style={{ fontSize: 13, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, minWidth: 0 }}>{u.name}</span>
                <span style={{ fontSize: 12, color: "var(--text-subtle)", fontFamily: "'DM Mono',monospace", flexShrink: 0 }}>{u.date.slice(5)} · {u.days === 0 ? "今天" : `${u.days} 天後`}</span>
              </button>
            ))}
            {upcoming.length > 5 && <span style={{ fontSize: 12, color: "var(--text-subtle)", padding: "2px 6px" }}>另有 {upcoming.length - 5} 個，可用上方「即將上線」篩選</span>}
          </div>
          </div>
        </section>

        {/* 地區分布：地球自己一張卡 */}
        <section style={{ ...panel, padding: "14px 16px", minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Ico name="pin" size={15} color="var(--accent)"/>
            <span style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}>地區分布</span>
            <span style={{ fontSize: 12, color: "var(--text-subtle)" }}>{regions.length} 個地區</span>
            {regionFilter !== "all" && (
              <button onClick={() => setRegionFilter("all")} style={{ marginLeft: "auto", fontSize: 12, color: "var(--accent-text)", background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", padding: 0 }}>清除地區篩選</button>
            )}
          </div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: showGlobe ? GLOBE_H : 0, margin: showGlobe ? "0 -16px" : 0 }}>
            {showGlobe ? (
              <Suspense fallback={<div style={{ flex: 1, minHeight: GLOBE_H }}/>}>
                <ProjectGlobe regions={regions} dark={dark} height={GLOBE_H} onRegion={(r) => setRegionFilter((cur) => (cur === r ? "all" : r))}/>
              </Suspense>
            ) : null}
          </div>
          <div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {regions.map((r) => {
                const on = regionFilter === r.region;
                return (
                  <button key={r.region} onClick={() => setRegionFilter(on ? "all" : r.region)} aria-pressed={on}
                    title={showGlobe && !COUNTRY_COORDS[r.region] ? "這個地區沒有座標，不在地球上" : undefined}
                    style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, padding: "3px 10px", borderRadius: 12, cursor: "pointer", fontFamily: "inherit",
                      border: `1px solid ${on ? "var(--accent)" : "var(--border-mid)"}`, background: on ? "var(--accent-subtle)" : "transparent", color: "var(--text)" }}>
                    <span style={{ width: 7, height: 7, borderRadius: "50%", background: LEVEL[r.level].dot }}/>{r.region}<span style={{ color: "var(--text-subtle)", fontFamily: "'DM Mono',monospace" }}>{r.count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* 篩選列 */}
      <div style={{ ...panel, padding: "12px 16px", marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ position: "relative", flex: "1 1 200px", maxWidth: 260 }}>
            <div style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
              <Ico name="search" size={14} color="var(--text-subtle)"/>
            </div>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="飯店名稱、地區、產品、PIC..."
              style={{ ...baseInput, paddingLeft: 32, fontSize: 13, width: "100%" }}/>
          </div>
          <FilterSelect label="" value={regionFilter} onChange={setRegionFilter} options={regionOptions}/>
          <FilterSelect label="" value={productFilter} onChange={setProductFilter} options={productOptions}/>
          <FilterSelect label="" value={picFilter} onChange={setPicFilter} options={picOptions}/>
          <FilterSelect label="" value={sort} onChange={setSort} options={sortOptions}/>
          <span style={{ marginLeft: "auto", display: "inline-flex", gap: 8, alignItems: "center" }}>
            <Seg value={view} onChange={setView} options={[{ value: "table", label: "表格" }, { value: "cards", label: "卡片" }]}/>
            <button onClick={onOpenNotif} className="hv-accent"
              style={{ display: "flex", alignItems: "center", gap: 6, background: "transparent", border: "1px solid var(--border)", borderRadius: 8,
                padding: "6px 12px", cursor: "pointer", fontFamily: "inherit", fontSize: 13, color: "var(--text-mid)" }}>
              <Ico name="bell" size={14} color="currentColor"/>通知設定
            </button>
          </span>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div style={{ textAlign: "center", padding: "60px 0", color: "var(--text-subtle)", fontSize: 14 }}>
          {projects.length === 0 ? "尚無專案，點擊右上角「新增專案」開始" : "找不到符合條件的專案"}
        </div>
      ) : view === "cards" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(500px,100%),1fr))", gap: 20 }}>
          {filtered.map((proj, idx) => {
            const mine = isMine(proj);
            const divider = showGroups && (idx === 0 || (!mine && idx === mineCount))
              ? <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 10 }}>{groupRow(mine)}<div style={{ flex: 1, height: 1, background: "var(--border)" }}/></div>
              : null;
            return <Fragment key={proj.id}>{divider}{renderCard(proj)}</Fragment>;
          })}
        </div>
      ) : (
        <div style={{ ...panel, padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr>
                {COLS.map((c) => {
                  const on = c.key && c.key === sortKey;
                  return (
                    <th key={c.label} className={(c.key ? "hv2-th " : "") + (c.sm ? "hv2-hide-sm" : "")} onClick={c.key ? () => clickHeader(c.key) : undefined}
                      aria-sort={on ? (sortDir > 0 ? "ascending" : "descending") : undefined}
                      style={{ textAlign: "left", fontWeight: 500, fontSize: 12, color: on ? "var(--text)" : "var(--text-subtle)", padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
                      {c.label}{on ? (sortDir > 0 ? " ↑" : " ↓") : ""}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {filtered.map((proj, idx) => {
                const mine = isMine(proj);
                const pct = calcPct(proj);
                const h = healthById[proj.id];
                const lv = pct === 100 ? null : h?.level || "green";
                const d = proj.info.launchDate ? Math.round((Date.parse(proj.info.launchDate) - Date.parse(today)) / 86400000) : null;
                const group = showGroups && (idx === 0 || (!mine && idx === mineCount));
                return (
                  <Fragment key={proj.id}>
                    {group && <tr><td colSpan={COLS.length} style={{ padding: "10px 12px 4px" }}>{groupRow(mine)}</td></tr>}
                    <tr className="hv2-tr" {...kbd(() => onOpen(proj.id), "link")}>
                      <td className="hv2-name" style={{ padding: "9px 12px", borderBottom: "1px solid var(--border)", maxWidth: 280 }}>
                        <div style={{ fontWeight: 500, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{proj.info.name || "（未命名）"}</div>
                        {lv && lv !== "green" && h?.reasons?.[0] && <div style={{ fontSize: 12, color: "var(--text-mid)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.reasons[0].text}{h.reasons.length > 1 ? `，另有 ${h.reasons.length - 1} 項` : ""}</div>}
                      </td>
                      <td style={{ padding: "9px 12px", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" }}>
                        {lv ? <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: LEVEL[lv].fg, fontSize: 12 }}><span style={{ width: 8, height: 8, borderRadius: "50%", background: LEVEL[lv].dot }}/>{LEVEL[lv].label}</span>
                          : <span style={{ fontSize: 12, color: "var(--green)" }}>✓ 完成</span>}
                      </td>
                      <td className="hv2-hide-sm" style={{ padding: "9px 12px", borderBottom: "1px solid var(--border)", color: "var(--text-mid)", whiteSpace: "nowrap" }}>{regionOf(proj) || "—"}</td>
                      <td className="hv2-hide-sm" style={{ padding: "9px 12px", borderBottom: "1px solid var(--border)" }}>
                        <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "2px 8px" }}>
                          {(proj.info.products || []).map((p) => (
                            <span key={p} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-mid)" }}>
                              <span style={{ width: 6, height: 6, borderRadius: "50%", background: PRODUCT_COLORS[p] || "var(--accent)" }}/>{p}
                            </span>
                          ))}
                        </span>
                      </td>
                      <td style={{ padding: "9px 12px", borderBottom: "1px solid var(--border)", color: "var(--text-mid)", whiteSpace: "nowrap" }}>{proj.info.pic || "—"}</td>
                      <td style={{ padding: "9px 12px", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap", fontFamily: "'DM Mono',monospace", fontSize: 12 }}>
                        <span style={{ color: "var(--text)" }}>{proj.info.launchDate || "—"}</span>
                        {d !== null && d >= 0 && pct < 100 && <span style={{ marginLeft: 6, color: d <= 7 ? "var(--red)" : d <= 30 ? "var(--amber)" : "var(--text-subtle)" }}>{d === 0 ? "今天" : `${d}天後`}</span>}
                      </td>
                      <td style={{ padding: "9px 12px", borderBottom: "1px solid var(--border)", minWidth: 120 }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <MiniBar pct={pct} color={pct === 100 ? "var(--green)" : "var(--accent)"}/>
                          <span style={{ fontSize: 12, fontFamily: "'DM Mono',monospace", color: pct === 100 ? "var(--green)" : "var(--accent-text)", minWidth: 34, textAlign: "right" }}>{pct}%</span>
                        </span>
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
