import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDigest, digestEmail } from "../../supabase/functions/_shared/digest.js";
import { projectHealth, isFirstWorkdayOfWeek } from "../../supabase/functions/_shared/health.js";

const none = { batch1: { applicable: false, done: true }, batch2: { applicable: false, done: true } };
const mk = (id, tasks, prevLevel = "green") => {
  const today = "2026-12-11";
  return { id, name: `飯店${id}`, tasks, info: {}, batches: none, prevLevel, health: projectHealth({ today, batches: none, tasks }) };
};

test("buildDigest（週報）：逾期、卡住、7 天內到期都列出；有項目就寄，上一封有的不標新", () => {
  const p = mk("a", [
    { id: "t1", name: "收資料", kind: "task", start: "2026-11-23", end: "2026-11-27", completed: false },
    { id: "t2", name: "確認菜單", kind: "task", start: "2026-12-10", end: "2026-12-17", completed: false },
    { id: "t4", name: "下週以後", kind: "task", start: "2026-12-10", end: "2026-12-18", completed: false },
    { id: "t3", name: "很久以後", kind: "task", start: "2026-12-10", end: "2027-01-15", completed: false },
  ], "yellow");
  const d = buildDigest({ today: "2026-12-11", projects: [p] });
  assert.deepEqual(d.items.map((i) => i.key), ["a:overdue:t1", "a:due:t2:2026-12-17"]);
  assert.equal(d.changed, true);
  assert.deepEqual(d.turnedRed.map((r) => r.id), ["a"]); // 逾期 10 個工作日 → 紅，上一封是黃
  const again = buildDigest({ today: "2026-12-11", projects: [p], prevKeys: d.keys });
  assert.equal(again.changed, true); // 週報：內容和上一封一樣也照寄
  assert.ok(again.items.every((i) => !i.isNew));
});

test("buildDigest：沒有任何項目時不寄；第一次有紀錄（prevLevel 空）不算轉紅", () => {
  assert.equal(buildDigest({ today: "2026-12-11", projects: [mk("b", [])] }).changed, false);
  const p = mk("c", [{ id: "x", name: "x", kind: "task", start: "2026-11-02", end: "2026-11-03", completed: false }], null);
  assert.equal(buildDigest({ today: "2026-12-11", projects: [p] }).turnedRed.length, 0);
});

test("isFirstWorkdayOfWeek：通常是週一，週一放假就順延", () => {
  assert.equal(isFirstWorkdayOfWeek("2026-12-14"), true);   // 週一
  assert.equal(isFirstWorkdayOfWeek("2026-12-15"), false);  // 週二
  assert.equal(isFirstWorkdayOfWeek("2026-12-13"), false);  // 週日
  const cal = { holidays: new Set(["2026-12-14"]), workdays: new Set() };
  assert.equal(isFirstWorkdayOfWeek("2026-12-14", cal), false);
  assert.equal(isFirstWorkdayOfWeek("2026-12-15", cal), true);
  assert.equal(isFirstWorkdayOfWeek("2026-12-16", cal), false);
});

test("digestEmail：專案名稱會跳脫 HTML", () => {
  const p = mk("<b>", [{ id: "x", name: "<script>", kind: "task", start: "2026-12-01", end: "2026-12-03", completed: false }]);
  const d = buildDigest({ today: "2026-12-11", projects: [p] });
  const { html, subject } = digestEmail({ picName: "Jim", today: "2026-12-11", digest: d, projects: [p], dashboard: "https://example.test" });
  assert.ok(!html.includes("<script>"));
  assert.match(subject, /^【專案週報】.*本週 \d+ 件事要處理/);
  assert.match(html, /專案週報/);
});
