// 專案健康度（紅／黃／綠）與「等誰」的單一來源（2026-12-11，Jim 與 Machu 討論後定案）。
// 前端首頁與 Edge Function（send-digest）共用；純 JS、無相依，日期一律 'YYYY-MM-DD'。
//
// 規則（HEALTH_RULES 是唯一要改數字的地方）：
//   紅：任一項目逾期超過 5 個工作日（Jim 12/11 決定 5 天）／卡住等人超過 10 個工作日／
//       上線日 14 天內第一批仍未完成／批次期限已過超過 5 個工作日仍未完成
//   黃：逾期 1–5 個工作日／卡住等人 5–10 個工作日／上線日 30 天內第一批仍未完成／
//       批次期限 7 天內（或已過 1–5 個工作日）仍未完成
//   其餘綠。上線日已過（今天之前）的專案不看批次期限，逾期／卡住的項目照算。
// 「卡住」＝項目已開始、未完成，「等誰」不是內部，而且有人在時程裡設定過「等誰」（waiting_since 有值）；
// 天數從 waiting_since 起算（但不早於項目起日）。範本帶進來的預設「等誰」沒有 waiting_since，不算卡住，
// 避免本來就排了 10 天的飯店資料收集一開始就被標黃；這類項目拖延時由「逾期」規則抓。
// 工作日以週一到週五為準，扣掉傳入日曆的休息日、加回補班日。

export const HEALTH_RULES = {
  redOverdueWd: 5,
  redStuckWd: 10,
  yellowStuckWd: 5,
  redGoLiveDays: 14,
  yellowGoLiveDays: 30,
  yellowBatchDays: 7,
};

export const WAITING_ON = [
  { value: "hotel", label: "飯店" },
  { value: "client", label: "客戶" },
  { value: "rd", label: "RD" },
  { value: "vendor", label: "廠商" },
  { value: "internal", label: "內部" },
];
export const WAITING_ON_VALUES = WAITING_ON.map((o) => o.value);
export const waitingOnLabel = (v) => WAITING_ON.find((o) => o.value === v)?.label || "";

/**
 * 範本項目的 owner 文字 → 預設「等誰」。範本項目也可以直接寫 waitingOn 覆蓋。
 * 「客戶」在現有範本裡指的是飯店端（資料收集類），所以對應「飯店」。
 */
export function waitingOnFromOwner(owner) {
  const o = String(owner || "");
  if (/廠商/.test(o)) return "vendor";
  if (/客戶|飯店/.test(o)) return "hotel";
  if (/RD/i.test(o)) return "rd";
  if (/Aiello/i.test(o)) return "internal";
  return null;
}

const DAY = 86400000;
const MAX_SPAN = 3660;
const dn = (iso) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY);
const isoOf = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const okIso = (v) => typeof v === "string" && ISO.test(v.slice(0, 10)) ? v.slice(0, 10) : null;

/** cal = { holidays:Set<iso>, workdays:Set<iso> }（都可省略）。 */
export function isWorkday(iso, cal) {
  if (cal?.workdays?.has(iso)) return true;
  if (cal?.holidays?.has(iso)) return false;
  const w = new Date(dn(iso) * DAY).getUTCDay();
  return w !== 0 && w !== 6;
}

/** iso 是否為它那一週（週一到週日）的第一個工作日。週報用：週一放假就順延到當週下一個工作日。 */
export function isFirstWorkdayOfWeek(iso, cal) {
  if (!isWorkday(iso, cal)) return false;
  const n = dn(iso);
  const dow = (new Date(n * DAY).getUTCDay() + 6) % 7; // 週一 = 0
  for (let x = n - dow; x < n; x++) if (isWorkday(isoOf(x), cal)) return false;
  return true;
}

/** (from, to] 之間的工作日數；to <= from 時為 0。 */
export function workdaysAfter(fromIso, toIso, cal) {
  const a = dn(fromIso), b = Math.min(dn(toIso), dn(fromIso) + MAX_SPAN);
  let n = 0;
  for (let x = a + 1; x <= b; x++) if (isWorkday(isoOf(x), cal)) n++;
  return n;
}

export const calendarDays = (fromIso, toIso) => dn(toIso) - dn(fromIso);

/** work_calendars／project_non_working_days 的列 → cal。同一天出現多次時以後面的為準（專案的列放後面就能覆蓋地區）。 */
export function calFromRows(...lists) {
  const byDay = new Map();
  for (const rows of lists) for (const r of rows || []) {
    const d = okIso(r.day);
    if (d) byDay.set(d, r.kind === "workday" ? "workday" : "holiday");
  }
  const holidays = new Set(), workdays = new Set();
  for (const [d, k] of byDay) (k === "workday" ? workdays : holidays).add(d);
  return { holidays, workdays };
}

/** tasks 資料列（或 App 狀態裡的任務）→ projectHealth 用的格式。里程碑日期在 deadline，任務／階段在 period_start／period_end。 */
export function taskForHealth(t) {
  const kind = t.kind || (t.type === "deadline" ? "milestone" : "task");
  const start = kind === "milestone" ? okIso(t.deadline) ?? okIso(t.period_start) : okIso(t.period_start) ?? okIso(t.deadline);
  const end = kind === "milestone" ? start : okIso(t.period_end) ?? start;
  return {
    id: t.id, name: (t.name || "").trim() || "（未命名）", kind, start, end, completed: !!t.completed,
    waitingOn: t.waiting_on || null, waitingSince: t.waiting_since || null, pic: t.pic || "",
  };
}

const LEVEL_RANK = { green: 0, yellow: 1, red: 2 };
export const worse = (a, b) => (LEVEL_RANK[b] > LEVEL_RANK[a] ? b : a);

/**
 * @param {object} p
 * @param {string} p.today  'YYYY-MM-DD'（呼叫端的當地日期）
 * @param {{launchDate?:string, batch1Deadline?:string, batch2Deadline?:string}} p.info
 * @param {{batch1:{applicable:boolean,done:boolean}, batch2:{applicable:boolean,done:boolean}}} p.batches  checklist.js 的 batchStatus()
 * @param {Array<{id?:string,name:string,kind:string,start:?string,end:?string,completed:boolean,waitingOn?:?string,waitingSince?:?string}>} p.tasks
 * @param {{holidays?:Set,workdays?:Set}} [p.cal]
 * @returns {{ level:'green'|'yellow'|'red', reasons:{level:string,code:string,text:string}[],
 *            overdue:{id?:string,name:string,days:number}[], stuck:{id?:string,name:string,waitingOn:string,days:number}[] }}
 */
export function projectHealth({ today, info = {}, batches, tasks = [], cal }) {
  const R = HEALTH_RULES;
  const reasons = [];
  const overdue = [], stuck = [];
  const add = (level, code, text) => reasons.push({ level, code, text });

  for (const t of tasks) {
    if (!t || t.kind === "phase" || t.completed) continue;
    const end = okIso(t.end), start = okIso(t.start);
    if (end && end < today) {
      const days = workdaysAfter(end, today, cal);
      if (days >= 1) overdue.push({ id: t.id, name: t.name, days });
    }
    const w = t.waitingOn;
    const ws = okIso(t.waitingSince);
    if (w && w !== "internal" && ws && start && start <= today) {
      const since = ws > start ? ws : start;
      const days = since <= today ? workdaysAfter(since, today, cal) : 0;
      if (days >= R.yellowStuckWd) stuck.push({ id: t.id, name: t.name, waitingOn: w, days });
    }
  }
  overdue.sort((a, b) => b.days - a.days);
  stuck.sort((a, b) => b.days - a.days);
  for (const o of overdue) {
    add(o.days > R.redOverdueWd ? "red" : "yellow", "overdue", `「${o.name}」逾期 ${o.days} 個工作日`);
  }
  for (const s of stuck) {
    add(s.days > R.redStuckWd ? "red" : "yellow", "stuck", `「${s.name}」等${waitingOnLabel(s.waitingOn)} ${s.days} 個工作日`);
  }

  const b1 = batches?.batch1, b2 = batches?.batch2;
  const launch = okIso(info.launchDate);
  if (launch && launch >= today && b1?.applicable && !b1.done) {
    const d = calendarDays(today, launch);
    if (d <= R.redGoLiveDays) add("red", "golive", `上線日剩 ${d} 天，第一批還沒完成`);
    else if (d <= R.yellowGoLiveDays) add("yellow", "golive", `上線日剩 ${d} 天，第一批還沒完成`);
  }
  // 上線日已過的專案不再看批次期限（Jim 12/11 決定）：上線後還沒勾完的 checklist 多半只是沒回頭勾，不是真的卡住。
  const launched = !!launch && launch < today;
  [["第一批", okIso(info.batch1Deadline), b1], ["第二批", okIso(info.batch2Deadline), b2]].forEach(([label, dl, b]) => {
    if (launched || !dl || !b?.applicable || b.done) return;
    if (dl >= today) {
      const d = calendarDays(today, dl);
      if (d <= R.yellowBatchDays) add("yellow", "batch", `${label}期限剩 ${d} 天，還沒完成`);
    } else {
      const days = workdaysAfter(dl, today, cal);
      if (days >= 1) add(days > R.redOverdueWd ? "red" : "yellow", "batch", `${label}期限已過 ${days} 個工作日，還沒完成`);
    }
  });

  const level = reasons.reduce((lv, r) => worse(lv, r.level), "green");
  reasons.sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);
  return { level, reasons, overdue, stuck };
}
