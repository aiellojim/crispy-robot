// 新版首頁（HomePageV2）的資料整理。純函式、不碰 React／DOM，方便 node --test。
// 專案格式同 dbToUi（info、basicChecked、faqChecked、batch2Checked、tasks）；完成度由呼叫端傳入 pctOf，
// 避免這裡重抄一份 calcPct。日期一律用 YYYY-MM-DD 字串＋today（本地日期），不用 new Date() 取「現在」。

// 「比上週」要不要顯示：Jim 還沒決定，預設顯示在 3 張卡上。不要的話把這裡改成 false 即可，畫面會自動拿掉。
export const SHOW_WEEK_DELTA = true;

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
  if (pct === 100) return false;
  return [p.info.batch1Deadline, p.info.batch2Deadline].some((d) => d && daysBetween(asOf, d) < 0);
}

/** 即將上線：上線日在 asOf 起 0–30 天內（和舊版卡片同一個定義）。 */
export const isSoonOn = (p, asOf) => {
  const d = daysBetween(asOf, p.info.launchDate);
  return d !== null && d >= 0 && d <= 30;
};

/**
 * 頂部 KPI。delta = 本週數字 − 7 天前的數字；null 代表不顯示比上週。
 * - 專案總數：7 天前已建立的專案數（createdAt）。
 * - 即將上線：以 7 天前為基準重算一次（上線日落在當時的 0–30 天內）。
 * - 逾期未完成：以 7 天前為基準重算，但完成度只有「現在」的值（沒有歷史快照），所以這週剛補完的專案
 *   不會算進上週，數字可能偏低。等 project_health_daily 累積滿 7 天後可改讀快照。
 * - 已完成資料：沒有完成日期的紀錄，不顯示比上週。
 */
export function kpis(projects, { today, pctOf }) {
  const weekAgo = addDays(today, -7);
  const pcts = new Map(projects.map((p) => [p.id, pctOf(p)]));
  const total = projects.length;
  const totalPrev = projects.filter((p) => (p.createdAt || "").slice(0, 10) <= weekAgo && p.createdAt).length;
  const overdue = projects.filter((p) => isOverdueOn(p, today, pcts.get(p.id))).length;
  const overduePrev = projects.filter((p) => isOverdueOn(p, weekAgo, pcts.get(p.id)) && (!p.createdAt || p.createdAt.slice(0, 10) <= weekAgo)).length;
  const soon = projects.filter((p) => isSoonOn(p, today)).length;
  const soonPrev = projects.filter((p) => isSoonOn(p, weekAgo) && (!p.createdAt || p.createdAt.slice(0, 10) <= weekAgo)).length;
  const done = projects.filter((p) => pcts.get(p.id) === 100).length;
  const delta = (now, prev) => (SHOW_WEEK_DELTA ? now - prev : null);
  return {
    total: { value: total, delta: delta(total, totalPrev) },
    overdue: { value: overdue, delta: delta(overdue, overduePrev) },
    soon: { value: soon, delta: delta(soon, soonPrev) },
    done: { value: done, delta: null },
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
        if (t.type !== "deadline" || t.completed || !t.deadline) continue;
        const d = daysBetween(today, t.deadline);
        if (d !== null && d >= 0 && d <= 7) items.push({ projId: p.id, name, pic, level: "due", text: `任務：${t.name || "未命名"}`, days: d, date: t.deadline });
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
