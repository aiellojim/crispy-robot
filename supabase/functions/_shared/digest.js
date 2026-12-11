// 每週 email digest（週報）的內容。2026-12-11 先做成每日，同日 Jim 覺得太多封，改成每週一封。
// 純函式，Edge Function send-digest 與測試共用。
//   - 只寄給 PIC 自己負責的專案
//   - 內容：「本週要處理」（逾期、卡住、未來 7 天內到期、7 天內的批次期限）＋和上一封比轉紅的專案
//   - 有任何項目就寄；標「新」的是上一封沒有的項目
import { waitingOnLabel, calendarDays } from "./health.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DUE_SOON_DAYS = 6; // 今天起 7 天內（週一寄就是到當週週日）

/**
 * @param {object} p
 * @param {string} p.today
 * @param {Array<{ id:string, name:string, health:{level:string,reasons:object[],overdue:object[],stuck:object[]},
 *                 prevLevel?:string|null, tasks:object[], info:object, batches:object, cal?:object }>} p.projects  這位 PIC 的專案
 * @param {string[]} [p.prevKeys]  上一封 digest 的項目 key
 * @returns {{ items:{key:string, project:string, projectId:string, text:string, isNew:boolean}[], turnedRed:{id:string,name:string,reasons:string[]}[], changed:boolean, keys:string[] }}
 */
export function buildDigest({ today, projects, prevKeys = [] }) {
  const prev = new Set(prevKeys);
  const items = [];
  const add = (proj, key, text) => items.push({ key: `${proj.id}:${key}`, project: proj.name, projectId: proj.id, text, isNew: !prev.has(`${proj.id}:${key}`) });

  for (const proj of projects) {
    const h = proj.health;
    for (const o of h.overdue) add(proj, `overdue:${o.id ?? o.name}`, `「${o.name}」已逾期 ${o.days} 個工作日`);
    for (const s of h.stuck) add(proj, `stuck:${s.id ?? s.name}:${s.waitingOn}`, `「${s.name}」在等${waitingOnLabel(s.waitingOn)}，已 ${s.days} 個工作日`);
    for (const t of proj.tasks) {
      if (t.completed || t.kind === "phase" || !t.end || t.end < today) continue;
      if (calendarDays(today, t.end) <= DUE_SOON_DAYS) add(proj, `due:${t.id ?? t.name}:${t.end}`, `「${t.name}」${t.end === today ? "今天到期" : `${t.end} 到期`}`);
    }
    for (const r of h.reasons) if (r.code === "batch" || r.code === "golive") add(proj, `${r.code}:${r.text.slice(0, 4)}`, r.text);
  }
  const turnedRed = projects
    .filter((p) => p.health.level === "red" && p.prevLevel && p.prevLevel !== "red")
    .map((p) => ({ id: p.id, name: p.name, reasons: p.health.reasons.filter((r) => r.level === "red").map((r) => r.text) }));

  const keys = [...items.map((i) => i.key), ...turnedRed.map((r) => `${r.id}:turned-red`)].sort();
  const changed = keys.length > 0; // 週報：有項目就寄（欄位名沿用，send-digest 用它判斷要不要寄）
  return { items, turnedRed, changed, keys };
}

/** digest → email 主旨與 HTML。dashboard 是儀表板網址。 */
export function digestEmail({ picName, today, digest, projects, dashboard }) {
  const newCount = digest.items.filter((i) => i.isNew).length;
  const subject = digest.turnedRed.length
    ? `【專案週報】${digest.turnedRed.length} 個專案轉紅燈，本週 ${digest.items.length} 件事要處理（${today}）`
    : `【專案週報】本週 ${digest.items.length} 件事要處理${newCount ? `，${newCount} 件是新的` : ""}（${today}）`;
  const dot = { red: "#E5484D", yellow: "#F5A524", green: "#30A46C" };
  const byProject = new Map();
  for (const it of digest.items) {
    if (!byProject.has(it.projectId)) byProject.set(it.projectId, []);
    byProject.get(it.projectId).push(it);
  }
  const redBlock = digest.turnedRed.length ? `
      <h2 style="font-size:15px;margin:0 0 10px;color:#B42318;">上週以來轉紅燈</h2>
      ${digest.turnedRed.map((r) => `<p style="margin:0 0 8px;font-size:14px;line-height:1.6;"><strong>${esc(r.name)}</strong>：${r.reasons.map(esc).join("；")}</p>`).join("")}
      <div style="height:12px"></div>` : "";
  const list = projects.filter((p) => byProject.has(p.id)).map((p) => `
      <div style="margin:0 0 14px;">
        <p style="margin:0 0 6px;font-size:14px;"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${dot[p.health.level]};margin-right:6px;"></span><strong>${esc(p.name)}</strong></p>
        <ul style="margin:0;padding-left:20px;font-size:13px;line-height:1.7;color:#333;">
          ${byProject.get(p.id).map((it) => `<li>${it.isNew ? '<span style="color:#E8621A;font-weight:600;">新 </span>' : ""}${esc(it.text)}</li>`).join("")}
        </ul>
      </div>`).join("");
  const html = `<!DOCTYPE html>
<html lang="zh-TW"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#F5F5F5;font-family:'Noto Sans TC',sans-serif;">
  <div style="max-width:560px;margin:32px auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #E5E5E5;">
    <div style="background:#E8621A;padding:20px 28px;">
      <p style="margin:0;color:#fff;font-size:12px;opacity:0.8;">Aiello 專案交付中心 · ${esc(today)}</p>
      <h1 style="margin:6px 0 0;color:#fff;font-size:19px;font-weight:700;">${esc(picName)} 的專案週報</h1>
    </div>
    <div style="padding:24px 28px;">
      ${redBlock}
      <h2 style="font-size:15px;margin:0 0 10px;color:#111;">本週要處理（${digest.items.length}）</h2>
      ${list || '<p style="font-size:13px;color:#666;">沒有逾期、卡住或本週到期的項目。</p>'}
      <a href="${dashboard}" style="display:inline-block;margin-top:8px;padding:10px 20px;background:#E8621A;color:#fff;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;">打開儀表板</a>
    </div>
    <div style="padding:12px 28px;border-top:1px solid #E5E5E5;font-size:11px;color:#A3A3A3;line-height:1.6;">
      每週一早上 8:30 寄出（週一放假就順延到當週第一個工作日），只列你是 PIC 的專案。標「新」的是上一封沒有的項目；平常的狀況看儀表板首頁的燈號。
    </div>
  </div>
</body></html>`;
  return { subject, html };
}
