// 新版首頁（2026-12-22）。資料整理全在 homeData.js；共用元件由 kit 傳入（避免跟 hotel-project-dashboard.jsx 循環 import）。
// 版面：KPI 一條 → 需要處理｜地球＋地區 → 接下來 4 週上線（每案一列，看得到批次期限跟上線日的間隔）→ 專案列表（卡片／表格）。
// 所有篩選（KPI、健康度、地區、產品、PIC、搜尋）作用在同一份列表，有套用時工具列會列出來、可一次清掉。
import { useState, useMemo, useEffect, lazy, Suspense, Fragment } from "react";
import { kpis, needsList, launchLanes, regionDetail, sortProjects, regionOf, isMineBy, isOverdueOn, isSoonOn, daysBetween, addDays } from "./homeData.js";
import { regionTime } from "./regionTime.js";
import { CSS } from "./homeV3Css.js";

const GlobeStage = lazy(() => import("./GlobeStage.jsx"));
const LV = {
  red: { label: "紅燈", dot: "#E5484D", fg: "var(--red)", bg: "var(--red-subtle)" },
  yellow: { label: "黃燈", dot: "#F5A524", fg: "var(--amber)", bg: "var(--amber-subtle)" },
  green: { label: "綠燈", dot: "#30A46C", fg: "var(--green)", bg: "var(--green-subtle)" },
};
const LEVELS = ["red", "yellow", "green"];
const SORTS = [
  { value: "created:-1", label: "新增時間（最新）" }, { value: "created:1", label: "新增時間（最舊）" },
  { value: "launch:1", label: "上線日期（最近）" }, { value: "launch:-1", label: "上線日期（最遠）" }, { value: "health:-1", label: "健康度（紅燈優先）" },
];
const COLS = [["name", "專案"], ["health", "健康度"], ["region", "地區"], [null, "產品"], ["pic", "PIC"], ["launch", "上線日"], ["pct", "完成度"]];
const KPI_LABEL = { overdue: "逾期未完成", soon: "30 天內上線", done: "已完成資料" };
const md = (iso) => (iso ? `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}` : "");
const inDays = (d) => (d === 0 ? "今天" : d > 0 ? `${d} 天後` : `已過 ${-d} 天`);

function useMedia(q) {
  const [m, setM] = useState(() => window.matchMedia?.(q).matches ?? false);
  useEffect(() => { const mq = window.matchMedia(q), f = () => setM(mq.matches); mq.addEventListener("change", f); return () => mq.removeEventListener("change", f); }, [q]);
  return m;
}
function useDark(isDark) {
  const [d, setD] = useState(isDark);
  useEffect(() => {
    const f = () => setD(isDark()); f();
    const mo = new MutationObserver(f); mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)"); mq.addEventListener("change", f);
    return () => { mo.disconnect(); mq.removeEventListener("change", f); };
  }, [isDark]);
  return d;
}
const useNow = () => { const [n, setN] = useState(() => new Date()); useEffect(() => { const t = setInterval(() => setN(new Date()), 30000); return () => clearInterval(t); }, []); return n; };
const usePref = (key, init) => {
  const [v, setV] = useState(() => { try { return localStorage.getItem(key) || init; } catch { return init; } });
  useEffect(() => { try { localStorage.setItem(key, v); } catch { /* 無痕模式 */ } }, [key, v]);
  return [v, setV];
};
const hasWebGL = () => { try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; } };

const Dot = ({ c }) => <span className="dot" style={{ background: c }}/>;
const HealthBar = ({ r }) => <span className="hb" aria-hidden="true">{LEVELS.map((l) => (r[l] ? <i key={l} style={{ flex: r[l], background: LV[l].dot }}/> : null))}</span>;
const Seg = ({ value, onChange, options, label }) => (
  <span className="sg" role="group" aria-label={label}>{options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</span>
);
const Health = ({ level, done }) => (done
  ? <span className="chip" style={{ color: "var(--green)", background: "var(--green-subtle)" }}>完成</span>
  : <span className="chip" style={{ color: LV[level].fg, background: LV[level].bg }}>{LV[level].label}</span>);
const Progress = ({ sections, pct }) => (
  <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
    <span className={`pg${pct === 100 ? " full" : ""}`} aria-hidden="true">
      {sections.length ? sections.map((s) => <i key={s.label} style={{ flex: s.total }}><u style={{ width: `${(s.done / s.total) * 100}%` }}/></i>) : <i style={{ flex: 1 }}/>}
    </span>
    <b style={{ fontWeight: 600, minWidth: 34, textAlign: "right" }}>{pct}%</b>
  </span>
);

function Launches({ lanes, today, onOpen }) {
  const pos = (d) => `${(d / 28) * 100}%`;
  const dow = new Date(today + "T00:00:00Z").getUTCDay(), sat = (6 - dow + 7) % 7;
  const grid = (
    <>
      {[-1, 0, 1, 2, 3, 4].map((i) => { const a = Math.max(0, sat + i * 7), b = Math.min(28, sat + i * 7 + 2); return b > a ? <span key={i} className="we" style={{ left: pos(a), width: pos(b - a) }}/> : null; })}
      {[0, 7, 14, 21, 28].map((d) => <span key={d} className="wk" style={{ left: pos(d), ...(d === 0 ? { background: "var(--accent)", width: 2 } : null) }}/>)}
    </>
  );
  return (
    <section className="pn tl" aria-label="接下來 4 週上線">
      <div className="hd">
        <h2>接下來 4 週上線</h2><span className="mut">{lanes.length} 個專案</span>
        {lanes.length > 0 && <span className="mut smx" style={{ marginLeft: "auto", display: "flex", gap: 16, fontSize: 12, alignItems: "center" }}>
          <span><span className="dot" style={{ border: "2px solid var(--text-subtle)", marginRight: 6 }}/>批次期限</span>
          <span><span className="dot" style={{ background: "#E5484D", marginRight: 6 }}/>期限已過，資料未齊</span>
          <span><span className="dot" style={{ borderRadius: 2, transform: "rotate(45deg)", background: "var(--text-mid)", marginRight: 8 }}/>上線日（顏色為健康度）</span>
        </span>}
      </div>
      {lanes.length === 0 ? <div className="mut" style={{ padding: "0 18px 18px" }}>4 週內沒有專案上線。</div> : <>
        <div className="tg" style={{ height: 26, fontSize: 12 }} aria-hidden="true"><span/>
          <span className="tk mut">{[0, 7, 14, 21, 28].map((d) => <span key={d} style={{ left: pos(d), transform: d ? "translateX(-50%)" : "none", whiteSpace: "nowrap" }}>{d ? md(addDays(today, d)) : "今天"}</span>)}</span>
        </div>
        {lanes.map((u) => (
          <button key={u.projId} type="button" className="tg tr" onClick={() => onOpen(u.projId)}
            aria-label={`${u.name}，${u.date} 上線，${inDays(u.days)}，${LV[u.level].label}`}>
            <span className="cut" style={{ padding: "0 12px 0 18px", fontWeight: 500 }}>{u.name}</span>
            <span className="tk">{grid}
              <span className="bar" style={{ left: 0, width: pos(u.days) }}/>
              {u.marks.map((m) => <span key={m.label} className={`dl${m.late ? " late" : ""}`} style={{ left: pos(Math.max(0, m.days)) }} title={`${m.label}期限 ${m.date}（${inDays(m.days)}）`}/>)}
              <span className="go" style={{ left: pos(u.days), background: LV[u.level].dot }}/>
              <span className="gt" style={{ left: pos(u.days) }}><b style={{ fontWeight: 600 }}>{md(u.date)}</b><span className="mut smx">&emsp;{inDays(u.days)}</span></span>
            </span>
          </button>
        ))}
      </>}
    </section>
  );
}

export default function HomePageV3({ projects, healthById = {}, meName, onOpen, onOpenNotif, onRemove, kit, today }) {
  const { Ico, FilterSelect, baseInput, calcPct, PRODUCTS, PIC_OPTIONS, PRODUCT_COLORS, waitingOnLabel, kbd, isDarkTheme, sectionStats } = kit;
  const [q, setQ] = useState(""), [region, setRegion] = useState("all"), [product, setProduct] = useState("all"), [pic, setPic] = useState("all");
  const [kpi, setKpi] = useState(null), [health, setHealth] = useState(null), [sort, setSort] = useState("created:-1");
  const [view, setView] = usePref("hotel-dash-home-view-v2", "cards");
  const [scopePick, setScope] = useState(null), [hover, setHover] = useState(null);
  const reduced = useMedia("(prefers-reduced-motion: reduce)"), dark = useDark(isDarkTheme), now = useNow();
  const [webgl] = useState(hasWebGL);

  // 工具列捲動時貼在 App header 下緣；header 高度會變（手機換行），所以量實際高度
  const [top, setTop] = useState(0);
  useEffect(() => {
    const el = document.querySelector("[data-app-header]");
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setTop(el.offsetHeight)); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isMine = useMemo(() => isMineBy(meName), [meName]);
  const lvOf = (p) => healthById[p.id]?.level || "green";
  const k = useMemo(() => kpis(projects, { today, pctOf: calcPct }), [projects, today, calcPct]);
  const total = useMemo(() => { const o = { red: 0, yellow: 0, green: 0 }; projects.forEach((p) => { o[healthById[p.id]?.level || "green"] += 1; }); return o; }, [projects, healthById]);
  const hasMine = projects.some(isMine), scope = scopePick || (hasMine ? "mine" : "all");
  const needsAll = useMemo(() => needsList(projects, { today, pctOf: calcPct, healthById, waitingLabel: waitingOnLabel }), [projects, today, healthById, calcPct, waitingOnLabel]);
  const needs = scope === "mine" ? needsAll.filter((it) => isMine({ info: { pic: it.pic } })) : needsAll;
  const othersRed = scope === "mine" ? needsAll.filter((it) => it.level === "red" && !isMine({ info: { pic: it.pic } })) : [];
  const lanes = useMemo(() => launchLanes(projects, { today, healthById, pctOf: calcPct }), [projects, today, healthById, calcPct]);
  const regions = useMemo(() => regionDetail(projects, { healthById }), [projects, healthById]);
  const tip = regions.find((r) => r.region === hover);

  // KPI 每格的補充：直接說出最該看的那一個
  const worst = useMemo(() => projects.filter((p) => isOverdueOn(p, today, calcPct(p)))
    .map((p) => ({ n: p.info.name, d: Math.max(...[p.info.batch1Deadline, p.info.batch2Deadline].filter(Boolean).map((x) => -daysBetween(today, x))) })).sort((a, b) => b.d - a.d)[0], [projects, today, calcPct]);
  const next = useMemo(() => projects.filter((p) => isSoonOn(p, today)).sort((a, b) => a.info.launchDate.localeCompare(b.info.launchDate))[0], [projects, today]);

  const [sk, sd] = sort.split(":"), dir = +sd;
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const out = sortProjects(projects.filter((p) => {
      const pct = calcPct(p), rd = regionOf(p) || "未填";
      return (!s || [p.info.name, p.info.hotelId, rd, p.info.pic, ...(p.info.products || [])].join(" ").toLowerCase().includes(s))
        && (region === "all" || rd === region) && (product === "all" || (p.info.products || []).includes(product)) && (pic === "all" || p.info.pic === pic)
        && (!health || (healthById[p.id]?.level || "green") === health)
        && (kpi !== "overdue" || isOverdueOn(p, today, pct)) && (kpi !== "soon" || isSoonOn(p, today)) && (kpi !== "done" || pct === 100);
    }), { key: sk, dir, pctOf: calcPct, healthById });
    return hasMine ? [...out.filter(isMine), ...out.filter((p) => !isMine(p))] : out;
  }, [projects, q, region, product, pic, kpi, health, sk, dir, healthById, today, isMine, hasMine, calcPct]);
  const mineN = hasMine ? list.filter(isMine).length : 0, groups = mineN > 0 && mineN < list.length;
  const groupLabel = (p, i) => (groups && (i === 0 || i === mineN) ? (i < mineN ? `我負責的（${mineN}）` : `其他人的專案（${list.length - mineN}）`) : null);

  const active = [kpi && [KPI_LABEL[kpi], () => setKpi(null)], health && [LV[health].label, () => setHealth(null)], region !== "all" && [region, () => setRegion("all")],
    product !== "all" && [product, () => setProduct("all")], pic !== "all" && [pic, () => setPic("all")], q.trim() && [`「${q.trim()}」`, () => setQ("")]].filter(Boolean);
  const clear = () => { setKpi(null); setHealth(null); setRegion("all"); setProduct("all"); setPic("all"); setQ(""); };
  const unhover = (r) => setHover((c) => (c === r ? null : c)); // 只清自己，避免離開舊標籤時把剛移到的新項目清掉
  const pickRegion = (r) => setRegion((c) => (c === r ? "all" : r));

  const picOpts = [{ value: "all", label: "所有 PIC" }, ...[...new Set([...PIC_OPTIONS, ...projects.map((p) => p.info.pic).filter(Boolean)])].sort().map((v) => ({ value: v, label: v }))];
  const sortOpts = SORTS.some((o) => o.value === sort) ? SORTS : [...SORTS, { value: sort, label: `${COLS.find((c) => c[0] === sk)?.[1]}（${dir > 0 ? "由小到大" : "由大到小"}）` }];
  const kc = (id, value, label, extra, tone) => (
    <button type="button" className="kc" disabled={!value} aria-pressed={kpi === id} onClick={() => setKpi((v) => (v === id ? null : id))}>
      <span className="kl"><b style={tone && value ? { color: tone } : undefined}>{value}</b>{label}</span><span className="kx mut cut smx">{extra || "\u00a0"}</span>
    </button>
  );
  const products = (p) => (p.info.products || []).map((x) => <span key={x} style={{ display: "inline-flex", alignItems: "center", gap: 5, marginRight: 10 }}><span className="dot" style={{ width: 6, height: 6, background: PRODUCT_COLORS[x] || "var(--text-subtle)" }}/>{x}</span>);

  const card = (p) => {
    const pct = calcPct(p), h = healthById[p.id], done = pct === 100, sections = sectionStats(p), d = daysBetween(today, p.info.launchDate);
    const due = [["第一批期限", p.info.batch1Deadline], ["第二批期限", p.info.batch2Deadline]].map(([l, x]) => [l, x, daysBetween(today, x)]).filter((x) => x[2] !== null);
    const launched = d !== null && d < 0;
    const nd = done || launched ? null : due.find((x) => x[2] < 0) || due.sort((a, b) => a[2] - b[2])[0];
    const why = !done && h && h.level !== "green" ? h.reasons[0].text + (h.reasons.length > 1 ? `，另有 ${h.reasons.length - 1} 項` : "") : "";
    return (
      <article className="pn cd" {...kbd(() => onOpen(p.id), "link")} aria-label={p.info.name || "未命名專案"}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="ti cut">{p.info.name || "（未命名）"}</span>{p.info.hotelId && <span className="sub" style={{ fontSize: 12 }}>#{p.info.hotelId}</span>}
          <span style={{ marginLeft: "auto" }}><Health level={lvOf(p)} done={done}/></span>
        </div>
        <div className="mut cut" style={{ fontSize: 12, marginTop: 2 }} title={p.info.address || undefined}>{[regionOf(p), p.info.pic, p.info.address].filter(Boolean).join(" · ") || "\u00a0"}</div>
        <div className="cut" style={{ marginTop: 8, color: why ? LV[h.level].fg : undefined }} title={why || undefined}>{why || "\u00a0"}</div>
        <div className="dt">
          <div><span className="mut">上線日</span>{p.info.launchDate ? <><b style={{ fontWeight: 600 }}>{md(p.info.launchDate)}</b> <small className="mut" style={{ fontSize: 12 }}>{launched ? p.info.launchDate.slice(0, 4) : inDays(d)}</small></> : <span className="sub" style={{ fontSize: 13 }}>未定</span>}</div>
          <div><span className="mut">{nd ? nd[0] : "批次期限"}</span>{nd ? <><b style={{ fontWeight: 600 }}>{md(nd[1])}</b> <small style={{ fontSize: 12, color: nd[2] < 0 ? "var(--red)" : "var(--text-mid)" }}>{inDays(nd[2])}</small></> : <span className="sub" style={{ fontSize: 13 }}>{done ? "資料已齊" : launched ? "已上線" : "未定"}</span>}</div>
        </div>
        {sections.length ? <Progress sections={sections} pct={pct}/> : <span className="sub">此產品不追蹤資料進度</span>}
        <div className="mut" style={{ fontSize: 12, marginTop: 6, minHeight: 18 }}>{sections.map((s) => <span key={s.label} style={{ marginRight: 12, whiteSpace: "nowrap" }}>{s.label} {s.done}/{s.total}</span>)}</div>
        <div style={{ fontSize: 12, marginTop: "auto", paddingTop: 10, paddingRight: 36, display: "flex", flexWrap: "wrap", alignItems: "center" }}>
          {products(p)}{(p.info.integrations || []).length > 0 && <span className="sub">串接 {p.info.integrations.join("、")}</span>}
          {p.info.jiraEpic && <a href={p.info.jiraEpic} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ marginLeft: 10, color: "var(--accent-text)" }}>Jira Epic</a>}
        </div>
        <button type="button" className="rm" aria-label={`移除專案 ${p.info.name}`} title="移除專案" onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onRemove(p); }}><Ico name="trash" size={14} color="currentColor"/></button>
      </article>
    );
  };

  const needRow = (it, showPic = scope === "all") => {
    const lv = LV[it.level];
    return (
      <button key={it.projId} type="button" className="nr" onClick={() => onOpen(it.projId)}>
        <i style={{ background: lv ? lv.dot : "var(--border-mid)" }}/>
        <span style={{ minWidth: 0 }}><strong className="cut" style={{ display: "block" }}>{it.name}</strong>
          <span className="mut cut" style={{ display: "block" }}>{it.text}{it.more ? `，另有 ${it.more} 項` : ""}</span></span>
        <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
          {it.who && <span className="chip" style={{ boxShadow: "inset 0 0 0 1px var(--border-mid)" }}>等{it.who}</span>}
          {showPic && it.pic && <span className="mut smx" style={{ fontSize: 12 }}>{it.pic}</span>}
          <span className="chip" style={lv ? { color: lv.fg, background: lv.bg } : { background: "var(--surface-raised)" }}>{lv ? lv.label : inDays(it.days)}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="hv3" style={{ "--hv3-top": `${top}px` }}>
      <style>{CSS}</style>

      <section className="pn kp" aria-label="專案概況">
        <div className="kc"><b>{k.total.value}</b><span>專案總數</span><HealthBar r={total}/>
          <span className="hl">{LEVELS.map((l) => <button key={l} type="button" aria-pressed={health === l} onClick={() => setHealth((c) => (c === l ? null : l))}><Dot c={LV[l].dot}/>{LV[l].label} {total[l]}</button>)}</span>
        </div>
        {kc("overdue", k.overdue.value, "逾期未完成", worst && `最久：${worst.n}，${worst.d} 天`, "var(--red)")}
        {kc("soon", k.soon.value, "30 天內上線", next && `最近：${next.info.name}，${md(next.info.launchDate)}`)}
        {kc("done", k.done.value, "已完成資料", k.total.value ? `佔全部 ${Math.round((k.done.value / k.total.value) * 100)}%` : "")}
      </section>

      <div className="hero">
        <section className="pn nd" aria-label="需要處理">
          <div className="hd"><h2>需要處理</h2><span className="mut">{needs.length} 個專案</span>
            {hasMine && <span style={{ marginLeft: "auto" }}><Seg label="範圍" value={scope} onChange={setScope} options={[["mine", "我的"], ["all", "全部"]]}/></span>}</div>
          <div className="nl">
            {needs.length === 0 && <div className="mut" style={{ padding: 18 }}>目前沒有紅黃燈，也沒有 7 天內到期的項目。</div>}
            {needs.map((it) => needRow(it))}
            {othersRed.length > 0 && <><div className="nh">其他人的紅燈（{othersRed.length}）</div>{othersRed.map((it) => needRow(it, true))}</>}
          </div>
        </section>

        <section className="gl" aria-label="地區分布">
          <div className="gb">
            {webgl && <Suspense fallback={null}><GlobeStage regions={regions} dark={dark} reduced={reduced} active={region} hovered={hover} onRegion={pickRegion} onHover={setHover} onLeave={unhover}/></Suspense>}
            {tip && <div className="pn tip"><b style={{ fontWeight: 600, fontSize: 14 }}>{tip.region}</b>
              {tip.projects.slice(0, 5).map((p) => <div key={p.id}><Dot c={LV[p.level].dot}/><span className="cut" style={{ flex: 1 }}>{p.name}</span><span className="mut">{p.launch ? `${md(p.launch)} 上線` : "上線日未定"}</span></div>)}
              {tip.projects.length > 5 && <div className="mut">另有 {tip.projects.length - 5} 個</div>}</div>}
          </div>
          <div className="pn rg">
            {regions.map((r) => {
              const t = regionTime(r.region, now);
              return (
                <button key={r.region} type="button" className="rr" aria-pressed={region === r.region} data-hot={hover === r.region} onClick={() => pickRegion(r.region)}
                  onMouseMove={() => setHover(r.region)} onMouseLeave={() => unhover(r.region)} onFocus={() => setHover(r.region)} onBlur={() => unhover(r.region)}
                  title={t ? `當地${t.city ? `（${t.city}）` : ""} ${t.text}，${t.working ? "上班時間" : "非上班時間"}` : undefined}>
                  <span className="cut"><b style={{ fontWeight: 600 }}>{r.region}</b> {r.count}</span>
                  <span style={{ fontSize: 12, color: t?.working ? "var(--text)" : "var(--text-subtle)" }}>{t ? `${t.city}${t.city ? " " : ""}${t.text}` : ""}</span>
                  <HealthBar r={r}/>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <Launches lanes={lanes} today={today} onOpen={onOpen}/>

      <div className="pn tb">
        <span style={{ position: "relative", flex: "1 1 200px", maxWidth: 260 }}>
          <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none", lineHeight: 0 }}><Ico name="search" size={14} color="var(--text-subtle)"/></span>
          <input aria-label="搜尋專案" value={q} onChange={(e) => setQ(e.target.value)} placeholder="飯店名稱、ID、產品、PIC" style={{ ...baseInput, paddingLeft: 32, fontSize: 13, width: "100%" }}/>
        </span>
        <FilterSelect label="" value={region} onChange={setRegion} options={[{ value: "all", label: "所有地區" }, ...regions.map((r) => ({ value: r.region, label: r.region }))]}/>
        <FilterSelect label="" value={product} onChange={setProduct} options={[{ value: "all", label: "所有產品" }, ...PRODUCTS.map((p) => ({ value: p, label: p }))]}/>
        <FilterSelect label="" value={pic} onChange={setPic} options={picOpts}/>
        <FilterSelect label="" value={sort} onChange={setSort} options={sortOpts}/>
        <span style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
          <Seg label="檢視方式" value={view} onChange={setView} options={[["cards", "卡片"], ["table", "表格"]]}/>
          <button type="button" onClick={onOpenNotif} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "1px solid var(--border)", borderRadius: 8, padding: "5px 12px" }}><Ico name="bell" size={14} color="currentColor"/>通知設定</button>
        </span>
        {active.length > 0 && <div style={{ flexBasis: "100%", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><span className="mut">符合 {list.length} 個</span>
          {active.map(([l, f]) => <button key={l} type="button" onClick={f} aria-label={`取消篩選 ${l}`} className="chip" style={{ border: "1px solid var(--accent-border)", background: "var(--accent-subtle)" }}>{l}&emsp;✕</button>)}
          <button type="button" className="lk" onClick={clear}>全部清除</button></div>}
      </div>

      {list.length === 0 ? <div style={{ textAlign: "center", padding: "60px 0", color: "var(--text-canvas)" }}>{projects.length ? "找不到符合條件的專案" : "尚無專案，點擊右上角「新增專案」開始"}</div>
        : view === "cards" ? <div className="cg">{list.map((p, i) => { const g = groupLabel(p, i); return <Fragment key={p.id}>{g && <div className="gp">{g}</div>}{card(p)}</Fragment>; })}</div>
        : <div className="pn" style={{ overflowX: "auto" }}><table>
          <thead><tr>{COLS.map(([key, label]) => <th key={label} aria-sort={key === sk ? (dir > 0 ? "ascending" : "descending") : undefined}>
            {key ? <button type="button" onClick={() => setSort(key === sk ? `${key}:${-dir}` : `${key}:${key === "health" || key === "pct" ? -1 : 1}`)}>{label}{key === sk ? (dir > 0 ? " ↑" : " ↓") : ""}</button> : <span>{label}</span>}</th>)}</tr></thead>
          <tbody>{list.map((p, i) => {
            const g = groupLabel(p, i), pct = calcPct(p), h = healthById[p.id], d = daysBetween(today, p.info.launchDate);
            return <Fragment key={p.id}>
              {g && <tr><td colSpan={7} style={{ fontWeight: 600, background: "var(--surface-raised)" }}>{g}</td></tr>}
              <tr className="go2" {...kbd(() => onOpen(p.id), "link")}>
                <td style={{ maxWidth: 340 }}><div className="cut" style={{ fontWeight: 600 }}>{p.info.name || "（未命名）"}</div>{pct < 100 && h && h.level !== "green" && <div className="mut cut" style={{ fontSize: 12 }}>{h.reasons[0].text}</div>}</td>
                <td><Health level={lvOf(p)} done={pct === 100}/></td><td>{regionOf(p) || "—"}</td><td style={{ fontSize: 12 }}>{products(p)}</td><td>{p.info.pic || "—"}</td>
                <td style={{ whiteSpace: "nowrap" }}>{p.info.launchDate || <span className="sub">未定</span>}{d !== null && d >= 0 && pct < 100 && <span className="mut">&emsp;{inDays(d)}</span>}</td>
                <td style={{ minWidth: 150 }}><Progress sections={sectionStats(p)} pct={pct}/></td>
              </tr></Fragment>;
          })}</tbody></table></div>}
    </div>
  );
}
