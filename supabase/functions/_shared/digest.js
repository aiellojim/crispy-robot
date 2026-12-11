// 每日 email digest 的內容（2026-12-11 與 Machu 討論定案）。純函式，Edge Function send-digest 與測試共用。
//   - 只寄給 PIC 自己負責的專案
//   - 內容：「我需要處理」（逾期、卡住、3 個工作日內到期、7 天內的批次期限）＋今天轉紅的專案
//   - 跟上一封比沒有任何新變化就不寄
import { workdaysAfter, waitingOnLabel } from "./health.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DUE_SOON_WD = 3;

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
      const wd = workdaysAfter(today, t.end, proj.cal);
      if (wd <= DUE_SOON_WD) add(proj, `due:${t.id ?? t.name}:${t.end}`, `「${t.name}」${t.end === today ? "今天到期" : `${t.end} 到期`}`);
    }
    for (const r of h.reasons) if (r.code === "batch" || r.code === "golive") add(proj, `${r.code}:${r.text.slice(0, 4)}`, r.text);
  }
  const turnedRed = projects
    .filter((p) => p.health.level === "red" && p.prevLevel && p.prevLevel !== "red")
    .map((p) => ({ id: p.id, name: p.name, reasons: p.health.reasons.filter((r) => r.level === "red").map((r) => r.text) }));

  const keys = [...items.map((i) => i.key), ...turnedRed.map((r) => `${r.id}:turned-red`)].sort();
  const prevSorted = [...prev].sort();
  const changed = keys.length > 0 && (keys.length !== prevSorted.length || keys.some((k, i) => k !== prevSorted[i]));
  return { items, turnedRed, changed, keys };
}

/** digest → email 主旨與 HTML。dashboard 是儀表板網址。 */
export function digestEmail({ picName, today, digest, projects, dashboard }) {
  const newCount = digest.items.filter((i) => i.isNew).length;
  const subject = digest.turnedRed.length
    ? `【專案日報】${digest.turnedRed.length} 個專案轉紅燈，${digest.items.length} 件事要處理（${today}）`
    : `【專案日報】${digest.items.length} 件事要處理${newCount ? `，${newCount} 件是新的` : ""}（${today}）`;
  const dot = { red: "#E5484D", yellow: "#F5A524", green: "#30A46C" };
  const byProject = new Map();
  for (const it of digest.items) {
    if (!byProject.has(it.projectId)) byProject.set(it.projectId, []);
    byProject.get(it.projectId).push(it);
  }
  const redBlock = digest.turnedRed.length ? `
      <h2 style="font-size:15px;margin:0 0 10px;color:#B42318;">今天轉紅燈</h2>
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
      <h1 style="margin:6px 0 0;color:#fff;font-size:19px;font-weight:700;">${esc(picName)} 的專案日報</h1>
    </div>
    <div style="padding:24px 28px;">
      ${redBlock}
      <h2 style="font-size:15px;margin:0 0 10px;color:#111;">我需要處理（${digest.items.length}）</h2>
      ${list || '<p style="font-size:13px;color:#666;">沒有逾期、卡住或快到期的項目。</p>'}
      <a href="${dashboard}" style="display:inline-block;margin-top:8px;padding:10px 20px;background:#E8621A;color:#fff;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;">打開儀表板</a>
    </div>
    <div style="padding:12px 28px;border-top:1px solid #E5E5E5;font-size:11px;color:#A3A3A3;line-height:1.6;">
      平日早上 8:30 寄出，只列你是 PIC 的專案；跟前一封相比沒有變化的日子不寄。標「新」的是這次才出現的項目。
    </div>
  </div>
</body></html>`;
  return { subject, html };
}
