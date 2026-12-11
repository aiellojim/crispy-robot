// supabase/functions/send-digest/index.ts
// 每週 email digest（週報）：pg_cron 平日台灣 08:30 都會呼叫（見 migrations/20261211b_send_digest_cron.sql），
// 但只在「當週第一個台灣工作日」真的寄（通常是週一；週一放假就順延），其他天直接回 skipped。
// 2026-12-11 原本是每日一封，同日 Jim 改成週報。
// 部署：supabase functions deploy send-digest --no-verify-jwt
//   需要的環境變數：SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY（平台內建）、SMTP_HOST／SMTP_PORT／SMTP_USER／SMTP_PASS（沿用 send-email）、
//   DIGEST_CRON_SECRET（自己產生的隨機字串，和 Vault 的 digest_cron_secret 同值）
// 呼叫一定要帶 x-digest-secret；沒設定 DIGEST_CRON_SECRET 時一律拒絕。
// 測試：POST ?dry_run=1 只回傳每位 PIC 會收到什麼，不寄信、不寫資料庫。
//       POST ?only=<PIC 名稱> 只處理這位 PIC、真的寄給他本人，但不寫 digest_runs／project_health_daily，
//       也不管今天是不是寄送日，所以試寄不會影響正式那封的比對。dry_run 同樣不看寄送日。
// 規則：健康度在 _shared/health.js、內容在 _shared/digest.js；收件人只限 @aiello.ai。

import nodemailer from "npm:nodemailer@6.9.9";
import { projectHealth, calFromRows, taskForHealth, isWorkday, isFirstWorkdayOfWeek } from "../_shared/health.js";
import { batchStatus } from "../_shared/checklist.js";
import { buildDigest, digestEmail } from "../_shared/digest.js";

const SUPA_URL  = Deno.env.get("SUPABASE_URL")!;
const SUPA_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SECRET    = Deno.env.get("DIGEST_CRON_SECRET") ?? "";
const DASHBOARD = "https://hotel-dashboard-aiellojims-projects.vercel.app";
const FROM      = "Aiello <service@aiello.ai>";
const HOME_REGION = "台灣"; // 公司所在地：這天是台灣的休息日就整批不寄

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function rest(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SUPA_URL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${SUPA_KEY}`, apikey: SUPA_KEY, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${path.split("?")[0]} ${res.status}: ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

function taipeiToday(now = new Date()) {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}

const norm = (s: string) => String(s ?? "").trim().toLowerCase();

Deno.serve(async (req) => {
  if (!SECRET || req.headers.get("x-digest-secret") !== SECRET) return json({ error: "unauthorized" }, 401);
  const params = new URL(req.url).searchParams;
  const dryRun = params.get("dry_run") === "1";
  const only = norm(params.get("only") ?? "");
  const record = !dryRun && !only; // 試寄（only）不寫紀錄

  try {
    const today = taipeiToday();
    const [projects, progress, tasks, calRows, nwdRows, profiles, authData, prevHealth, prevRuns] = await Promise.all([
      rest("/rest/v1/projects?select=*"),
      rest("/rest/v1/project_progress?select=project_id,basic_checked,faq_checked,batch2_checked"),
      rest("/rest/v1/tasks?select=id,project_id,name,kind,type,deadline,period_start,period_end,completed,pic,waiting_on,waiting_since"),
      rest("/rest/v1/work_calendars?select=region,day,kind"),
      rest("/rest/v1/project_non_working_days?select=project_id,day,kind"),
      rest("/rest/v1/user_profiles?select=id,display_name,jira_email"),
      rest("/auth/v1/admin/users?per_page=1000"),
      rest(`/rest/v1/project_health_daily?select=project_id,day,level&day=lt.${today}&order=day.desc&limit=5000`),
      rest(`/rest/v1/digest_runs?select=pic,day,items,sent&day=lt.${today}&sent=eq.true&order=day.desc&limit=2000`),
    ]);

    const homeCal = calFromRows((calRows as any[]).filter((r) => r.region === HOME_REGION));
    if (!isWorkday(today, homeCal)) return json({ skipped: `${today} 是${HOME_REGION}休息日` });
    if (record && !isFirstWorkdayOfWeek(today, homeCal)) return json({ skipped: `${today} 不是本週第一個工作日，週報只在那天寄` });

    const progMap = new Map((progress as any[]).map((p) => [p.project_id, p]));
    const tasksBy = new Map<string, any[]>();
    for (const t of tasks as any[]) {
      if (!tasksBy.has(t.project_id)) tasksBy.set(t.project_id, []);
      tasksBy.get(t.project_id)!.push(t);
    }
    const prevLevel = new Map<string, string>();
    for (const h of prevHealth as any[]) if (!prevLevel.has(h.project_id)) prevLevel.set(h.project_id, h.level); // 已依日期新到舊排序
    const prevKeys = new Map<string, string[]>();
    for (const r of prevRuns as any[]) if (!prevKeys.has(norm(r.pic))) prevKeys.set(norm(r.pic), r.items ?? []);

    // ── 每個專案的健康度 ──
    const evaluated = (projects as any[]).map((p) => {
      const prog = progMap.get(p.id) ?? {};
      const cal = calFromRows(
        (calRows as any[]).filter((r) => r.region === p.region),
        (nwdRows as any[]).filter((r) => r.project_id === p.id),
      );
      const info = { launchDate: p.launch_date, batch1Deadline: p.batch1_deadline, batch2Deadline: p.batch2_deadline };
      const batches = batchStatus(p.products ?? [], p.integrations ?? [], { basic: prog.basic_checked, faq: prog.faq_checked, batch2: prog.batch2_checked });
      const ts = (tasksBy.get(p.id) ?? []).map(taskForHealth);
      const health = projectHealth({ today, info, batches, tasks: ts, cal });
      return { id: p.id, name: p.name || "（未命名）", pic: p.pic || "", info, batches, cal, tasks: ts, health, prevLevel: prevLevel.get(p.id) ?? null };
    });

    // ── 每位 PIC 一封 ──
    const users: any[] = authData?.users ?? [];
    const emailOf = (prof: any) => prof.jira_email || users.find((u) => u.id === prof.id)?.email || "";
    const byPic = new Map<string, typeof evaluated>();
    for (const e of evaluated) {
      if (!e.pic) continue;
      if (!byPic.has(norm(e.pic))) byPic.set(norm(e.pic), []);
      byPic.get(norm(e.pic))!.push(e);
    }

    const results: any[] = [];
    const runs: any[] = [];
    const transporter = dryRun ? null : nodemailer.createTransport({
      host: Deno.env.get("SMTP_HOST")!, port: Number(Deno.env.get("SMTP_PORT") ?? "587"), secure: false,
      auth: { user: Deno.env.get("SMTP_USER")!, pass: Deno.env.get("SMTP_PASS")! },
    });

    for (const [picKey, mine] of byPic) {
      if (only && picKey !== only) continue;
      const prof = (profiles as any[]).find((u) => norm(u.display_name) === picKey);
      const to = prof ? emailOf(prof) : "";
      const picName = mine[0].pic;
      const digest = buildDigest({ today, projects: mine, prevKeys: prevKeys.get(picKey) ?? [] });
      const base = { pic: picName, items: digest.items.length, turnedRed: digest.turnedRed.length };
      if (!to || !/@aiello\.ai$/i.test(to)) { results.push({ ...base, status: "skipped", why: "找不到 @aiello.ai 信箱" }); continue; }
      if (!only && !digest.changed) { results.push({ ...base, status: "skipped", why: "本週沒有項目" }); runs.push({ pic: picName, day: today, items: digest.keys, sent: false }); continue; }
      const { subject, html } = digestEmail({ picName, today, digest, projects: mine, dashboard: DASHBOARD });
      if (dryRun) { results.push({ ...base, status: "would-send", subject, lines: digest.items.map((i) => `${i.project}：${i.text}`) }); continue; }
      try {
        await transporter!.sendMail({ from: FROM, to, subject, html });
        results.push({ ...base, status: "sent" });
        if (record) runs.push({ pic: picName, day: today, items: digest.keys, sent: true });
      } catch (err: any) {
        results.push({ ...base, status: "error", error: err?.message ?? String(err) });
      }
    }

    if (only && !results.length) return json({ error: `找不到 PIC：${params.get("only")}` }, 404);
    if (record) {
      const healthRows = evaluated.map((e) => ({ project_id: e.id, day: today, level: e.health.level, reasons: e.health.reasons }));
      const upsert = { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" } };
      if (healthRows.length) await rest("/rest/v1/project_health_daily?on_conflict=project_id,day", { ...upsert, body: JSON.stringify(healthRows) });
      if (runs.length) await rest("/rest/v1/digest_runs?on_conflict=pic,day", { ...upsert, body: JSON.stringify(runs) });
    }
    return json({ today, dryRun, only: only || null, results });
  } catch (err: any) {
    return json({ error: err?.message ?? String(err) }, 500);
  }
});
