import { test } from "node:test";
import assert from "node:assert/strict";
import { projectHealth, workdaysAfter, waitingOnFromOwner, calFromRows } from "../../supabase/functions/_shared/health.js";
import { batchStatus } from "../../supabase/functions/_shared/checklist.js";

const none = { batch1: { applicable: false, done: true }, batch2: { applicable: false, done: true } };
const t = (o) => ({ name: "x", kind: "task", completed: false, start: null, end: null, ...o });

test("workdaysAfter 跳過週末與假日、加回補班日", () => {
  assert.equal(workdaysAfter("2026-12-11", "2026-12-14"), 1); // 週五 → 週一
  const cal = calFromRows([{ day: "2026-12-14", kind: "holiday" }, { day: "2026-12-12", kind: "workday" }]);
  assert.equal(workdaysAfter("2026-12-11", "2026-12-14", cal), 1); // 週六補班算、週一假日不算
  assert.equal(workdaysAfter("2026-12-14", "2026-12-11"), 0);
});

test("逾期 5 個工作日是黃、6 個是紅", () => {
  const yellow = projectHealth({ today: "2026-12-11", batches: none, tasks: [t({ start: "2026-11-30", end: "2026-12-04" })] });
  assert.equal(yellow.level, "yellow");
  assert.equal(yellow.overdue[0].days, 5);
  const red = projectHealth({ today: "2026-12-14", batches: none, tasks: [t({ start: "2026-11-30", end: "2026-12-04" })] });
  assert.equal(red.level, "red");
});

test("已完成與階段不算逾期", () => {
  const h = projectHealth({ today: "2026-12-11", batches: none, tasks: [
    t({ end: "2026-11-01", completed: true }), t({ kind: "phase", end: "2026-11-01" }),
  ] });
  assert.equal(h.level, "green");
});

test("卡住等人：內部不算、範本預設（沒有 waitingSince）不算；10 個工作日黃、11 個紅", () => {
  const base = { start: "2026-11-20", end: "2026-12-31", waitingSince: "2026-11-27" };
  assert.equal(projectHealth({ today: "2026-12-11", batches: none, tasks: [t({ start: "2026-11-01", end: "2026-12-31", waitingOn: "hotel" })] }).level, "green");
  assert.equal(projectHealth({ today: "2026-12-11", batches: none, tasks: [t({ ...base, waitingOn: "internal" })] }).level, "green");
  const y = projectHealth({ today: "2026-12-11", batches: none, tasks: [t({ ...base, waitingOn: "hotel" })] });
  assert.equal(y.stuck[0].days, 10);
  assert.equal(y.level, "yellow");
  assert.equal(projectHealth({ today: "2026-12-14", batches: none, tasks: [t({ ...base, waitingOn: "hotel" })] }).level, "red");
  // waiting_since 晚於起日時從 waiting_since 起算
  const s = projectHealth({ today: "2026-12-11", batches: none, tasks: [t({ ...base, waitingOn: "rd", waitingSince: "2026-12-09" })] });
  assert.equal(s.level, "green");
});

test("上線日 14 天內第一批未完成為紅、30 天內為黃", () => {
  const batches = { batch1: { applicable: true, done: false }, batch2: { applicable: false, done: true } };
  assert.equal(projectHealth({ today: "2026-12-11", info: { launchDate: "2026-12-25" }, batches }).level, "red");
  assert.equal(projectHealth({ today: "2026-12-11", info: { launchDate: "2027-01-10" }, batches }).level, "yellow");
  assert.equal(projectHealth({ today: "2026-12-11", info: { launchDate: "2027-02-10" }, batches }).level, "green");
});

test("批次期限 7 天內未完成為黃，過期超過 5 個工作日為紅", () => {
  const batches = { batch1: { applicable: true, done: false }, batch2: { applicable: true, done: true } };
  assert.equal(projectHealth({ today: "2026-12-11", info: { batch1Deadline: "2026-12-18" }, batches }).level, "yellow");
  assert.equal(projectHealth({ today: "2026-12-11", info: { batch1Deadline: "2026-12-01" }, batches }).level, "red");
  assert.equal(projectHealth({ today: "2026-12-11", info: { batch2Deadline: "2026-12-01" }, batches }).level, "green");
});

test("範本 owner 對應預設等誰", () => {
  assert.equal(waitingOnFromOwner("客戶"), "hotel");
  assert.equal(waitingOnFromOwner("Aiello / 客戶"), "hotel");
  assert.equal(waitingOnFromOwner("Aiello / 廠商"), "vendor");
  assert.equal(waitingOnFromOwner("Aiello"), "internal");
  assert.equal(waitingOnFromOwner(""), null);
});

test("batchStatus 依產品決定項目，IPTV 才算電視頻道", () => {
  const all = batchStatus(["ACA"], [], { basic: { "轉接情境與歡迎詞設定": true } });
  assert.deepEqual(all.batch1, { applicable: true, done: true, missing: [] });
  assert.equal(all.batch2.applicable, false);
  const gw = batchStatus(["GW"], [], {});
  assert.ok(!gw.batch1.missing.some((m) => m.startsWith("電視頻道")));
  assert.ok(batchStatus(["GW"], ["IPTV"], {}).batch1.missing.some((m) => m.startsWith("電視頻道")));
});

test("taskForHealth 與 healthOfProject：里程碑用 deadline、專案休息日覆蓋地區日曆", async () => {
  const { taskForHealth } = await import("../../supabase/functions/_shared/health.js");
  const { healthOfProject } = await import("./fromProject.js");
  assert.equal(taskForHealth({ kind: "milestone", deadline: "2026-12-01", name: "m" }).end, "2026-12-01");
  const proj = { id: "p1", info: { products: [], integrations: [], region: "台灣" }, basicChecked: {}, faqChecked: {}, batch2Checked: {},
    tasks: [{ kind: "task", name: "a", period_start: "2026-11-30", period_end: "2026-12-04", completed: false }] };
  assert.equal(healthOfProject(proj, { today: "2026-12-11" }).level, "yellow");
  // 12/7–12/11 全是專案休息日 → 逾期 0 個工作日
  const nwdRows = ["07", "08", "09", "10", "11"].map((d) => ({ project_id: "p1", day: `2026-12-${d}`, kind: "holiday" }));
  assert.equal(healthOfProject(proj, { today: "2026-12-11", nwdRows }).level, "green");
});

test("上線日已過的專案不看批次期限，逾期項目照算", () => {
  const batches = { batch1: { applicable: true, done: false }, batch2: { applicable: true, done: false } };
  const info = { launchDate: "2026-09-01", batch1Deadline: "2026-08-01", batch2Deadline: "2026-08-15" };
  assert.equal(projectHealth({ today: "2026-12-11", info, batches }).level, "green");
  const onLaunchDay = projectHealth({ today: "2026-12-11", info: { ...info, launchDate: "2026-12-11" }, batches });
  assert.equal(onLaunchDay.level, "red");
  const withOverdue = projectHealth({ today: "2026-12-11", info, batches, tasks: [t({ start: "2026-11-30", end: "2026-12-04" })] });
  assert.equal(withOverdue.level, "yellow"); // 逾期 5 個工作日＝黃，批次期限不再把它推成紅
  assert.ok(withOverdue.reasons.every((r) => r.code !== "batch"));
});
