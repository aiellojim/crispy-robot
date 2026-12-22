// 新版首頁（HomePageV2）的資料整理。純函式、不碰 React／DOM，方便 node --test。
// 專案格式同 dbToUi（info、basicChecked、faqChecked、batch2Checked、tasks）；完成度由呼叫端傳入 pctOf，
// 避免這裡重抄一份 calcPct。日期一律用 YYYY-MM-DD 字串＋today（本地日期），不用 new Date() 取「現在」。

const DAY = 86400000;
const dn = (iso) => Math.round(Date.parse(iso + "T00:00:00Z") / DAY);
export const daysBetween = (fromIso, toIso) => (fromIso && toIso ? dn(toIso) - dn(fromIso) : null);
export const addDays = (iso, n) => new Date((dn(iso) + n) * DAY).toISOString().slice(0, 10);

export const regionOf = (p) => (p.info.region === "其他" ? p.info.regionOther || "其他" : p.info.region) || "";
const norm = (s) => (s || "").trim().toLowerCase().replace(/\s+/g, "");
export const isMineBy = (meName) => {
  const me = norm(meName);
  return (p) => !!me && norm(p.info.pic) === me;
};

const LEVEL_RANK = { red: 2, yellow: 1, green: 0 };

/** 逾期未完成：任一批期限已過（< asOf）且完成度未滿 100%。 */
export function isOverdueOn(p, asOf, pct) {
  if (pct === 100 || (p.info.launchDate && daysBetween(asOf, p.info.launchDate) < 0)) return false; // 已上線不再算逾期，跟健康度同一條規則
  return [p.info.batch1Deadline, p.info.batch2Deadline].some((d) => d && daysBetween(asOf, d) < 0);
}

/** 時程項目的到期日：里程碑看 deadline、一般任務看結束日；已完成與階段（匯總列）回傳 null。 */
export const taskDue = (t) => (t.completed || t.kind === "phase" ? null : (t.type === "deadline" ? t.deadline : t.period_end || t.period_start) || null);

/** 即將上線：上線日在 asOf 起 0–30 天內（和舊版卡片同一個定義）。 */
export const isSoonOn = (p, asOf) => {
  const d = daysBetween(asOf, p.info.launchDate);
  return d !== null && d >= 0 && d <= 30;
};

/** 頂部 KPI。（「比上週」Jim 2026-12-17 看過 preview 後決定拿掉。） */
export function kpis(projects, { today, pctOf }) {
  const pcts = new Map(projects.map((p) => [p.id, pctOf(p)]));
  return {
    total: { value: projects.length },
    overdue: { value: projects.filter((p) => isOverdueOn(p, today, pcts.get(p.id))).length },
    soon: { value: projects.filter((p) => isSoonOn(p, today)).length },
    done: { value: projects.filter((p) => pcts.get(p.id) === 100).length },
  };
}

/**
 * 「需要處理」清單：健康度紅／黃燈的原因（卡住的附「等誰」），加上 7 天內到期的期限與任務、14 天內上線。
 * 排序：紅 → 黃 → 依天數近到遠；每個專案只留最急的一列（more = 其餘項數）。已完成（100%）的專案不列。
 * @returns {{projId,name,level:'red'|'yellow'|'due',text,who?:string,days?:number,date?:string,pic:string,more:number}[]}
 */
export function needsList(projects, { today, pctOf, healthById = {}, waitingLabel = (v) => v }) {
  const items = [];
  for (const p of projects) {
    const name = p.info.name || "（未命名）";
    const pic = p.info.pic || "";
    const pct = pctOf(p);
    const h = healthById[p.id];
    const codes = new Set();
    if (h && h.level !== "green" && pct < 100) {
      let stuckIdx = 0;
      for (const r of h.reasons) {
        if (r.level === "green") continue;
        codes.add(r.code);
        const it = { projId: p.id, name, pic, level: r.level, text: r.text, code: r.code };
        if (r.code === "stuck") {
          const s = (h.stuck || [])[stuckIdx++];
          if (s) { it.who = waitingLabel(s.waitingOn); it.days = -s.days; }
        }
        if (r.code === "golive") it.days = daysBetween(today, p.info.launchDate);
        items.push(it);
      }
    }
    if (pct < 100) {
      if (!codes.has("batch") && !codes.has("overdue")) {
        for (const [label, date] of [["第一批期限", p.info.batch1Deadline], ["第二批期限", p.info.batch2Deadline]]) {
          const d = daysBetween(today, date);
          if (d !== null && d >= 0 && d <= 7) items.push({ projId: p.id, name, pic, level: "due", text: `${label} ${date}`, days: d, date });
        }
      }
      const dl = daysBetween(today, p.info.launchDate);
      if (!codes.has("golive") && dl !== null && dl >= 0 && dl <= 14) {
        items.push({ projId: p.id, name, pic, level: "due", text: `上線日 ${p.info.launchDate}，完成度 ${pct}%`, days: dl, date: p.info.launchDate });
      }
    }
    if (!codes.has("overdue")) {
      for (const t of p.tasks || []) {
        const due = taskDue(t);
        if (!due) continue;
        const d = daysBetween(today, due);
        if (d !== null && d >= 0 && d <= 7) items.push({ projId: p.id, name, pic, level: "due", text: `任務：${t.name || "未命名"}`, days: d, date: due });
      }
    }
  }
  const rank = (it) => (it.level === "red" ? 0 : it.level === "yellow" ? 1 : 2);
  items.sort((a, b) => rank(a) - rank(b) || (a.days ?? 99) - (b.days ?? 99) || a.name.localeCompare(b.name));
  // 同一個專案只留最急的一列，其餘算成「另有 n 項」；有卡住等人的，「等誰」一律帶上。
  const byProj = new Map();
  for (const it of items) {
    const head = byProj.get(it.projId);
    if (!head) { byProj.set(it.projId, { ...it, more: 0 }); continue; }
    head.more += 1;
    if (!head.who && it.who) head.who = it.who;
  }
  return [...byProj.values()];
}

/** 接下來 N 天（含今天）要上線的專案，依日期排序。 */
export function upcomingLaunches(projects, { today, days = 28, healthById = {} }) {
  return projects
    .map((p) => ({ p, d: daysBetween(today, p.info.launchDate) }))
    .filter(({ d }) => d !== null && d >= 0 && d < days)
    .sort((a, b) => a.d - b.d || (a.p.info.name || "").localeCompare(b.p.info.name || ""))
    .map(({ p, d }) => ({ projId: p.id, name: p.info.name || "（未命名）", date: p.info.launchDate, days: d, level: healthById[p.id]?.level || "green", region: regionOf(p) }));
}

/** 地球用：依國家／地區彙總專案數與最差健康度。 */
export function regionSummary(projects, { healthById = {} } = {}) {
  const m = new Map();
  for (const p of projects) {
    const r = regionOf(p) || "未填";
    const cur = m.get(r) || { region: r, count: 0, level: "green" };
    cur.count += 1;
    const lv = healthById[p.id]?.level || "green";
    if (LEVEL_RANK[lv] > LEVEL_RANK[cur.level]) cur.level = lv;
    m.set(r, cur);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.region.localeCompare(b.region));
}

/** 表格排序。key：name | health | region | pic | launch | pct | created；dir：1 或 -1。空值一律排最後。 */
export function sortProjects(list, { key, dir = 1, pctOf, healthById = {} }) {
  const val = (p) => {
    switch (key) {
      case "name": return p.info.name || "";
      case "health": return LEVEL_RANK[healthById[p.id]?.level || "green"];
      case "region": return regionOf(p);
      case "pic": return p.info.pic || "";
      case "launch": return p.info.launchDate || "";
      case "pct": return pctOf(p);
      case "created": return p.createdAt || "";
      default: return "";
    }
  };
  return [...list].sort((a, b) => {
    const va = val(a), vb = val(b);
    const ea = va === "" || va === null, eb = vb === "" || vb === null;
    if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
    const c = typeof va === "number" ? va - vb : String(va).localeCompare(String(vb), "zh-Hant");
    return c * dir;
  });
}

/** 地球與地區清單用（V3）：每個地區的專案數、各燈號數、專案（最急的在前）。 */
export function regionDetail(projects, { healthById = {} } = {}) {
  const m = new Map();
  for (const p of projects) {
    const region = regionOf(p) || "未填";
    if (!m.has(region)) m.set(region, { region, count: 0, red: 0, yellow: 0, green: 0, projects: [] });
    const r = m.get(region), level = healthById[p.id]?.level || "green";
    r.count += 1; r[level] += 1;
    r.projects.push({ id: p.id, name: p.info.name || "（未命名）", level, launch: p.info.launchDate || "" });
  }
  for (const r of m.values()) {
    r.level = r.red ? "red" : r.yellow ? "yellow" : "green";
    r.projects.sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || (a.launch || "9").localeCompare(b.launch || "9"));
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.region.localeCompare(b.region));
}

/** 上線時程表的一列：窗內的批次期限與上線日。late = 已過期限且資料還沒收齊，畫在最左邊。 */
export function launchLanes(projects, { today, days = 28, healthById = {}, pctOf }) {
  const byId = new Map(projects.map((p) => [p.id, p]));
  return upcomingLaunches(projects, { today, days, healthById }).map((u) => {
    const p = byId.get(u.projId), pct = pctOf(p);
    const marks = [["第一批", p.info.batch1Deadline], ["第二批", p.info.batch2Deadline]]
      .map(([label, date]) => ({ label, date, days: daysBetween(today, date) }))
      .filter((x) => x.days !== null && x.days < days && (x.days >= 0 || pct < 100))
      .map((x) => ({ ...x, late: x.days < 0 }));
    return { ...u, pct, marks };
  });
}
