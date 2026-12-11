import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDigest, digestEmail } from "../../supabase/functions/_shared/digest.js";
import { projectHealth } from "../../supabase/functions/_shared/health.js";

const none = { batch1: { applicable: false, done: true }, batch2: { applicable: false, done: true } };
const mk = (id, tasks, prevLevel = "green") => {
  const today = "2026-12-11";
  return { id, name: `飯店${id}`, tasks, info: {}, batches: none, prevLevel, health: projectHealth({ today, batches: none, tasks }) };
};

test("buildDigest：逾期、卡住、3 個工作日內到期都列出；和上一封相同就不寄", () => {
  const p = mk("a", [
    { id: "t1", name: "收資料", kind: "task", start: "2026-11-23", end: "2026-11-27", completed: false },
    { id: "t2", name: "確認菜單", kind: "task", start: "2026-12-10", end: "2026-12-15", completed: false },
    { id: "t3", name: "很久以後", kind: "task", start: "2026-12-10", end: "2027-01-15", completed: false },
  ], "yellow");
  const d = buildDigest({ today: "2026-12-11", projects: [p] });
  assert.deepEqual(d.items.map((i) => i.key), ["a:overdue:t1", "a:due:t2:2026-12-15"]);
  assert.equal(d.changed, true);
  assert.deepEqual(d.turnedRed.map((r) => r.id), ["a"]); // 逾期 10 個工作日 → 紅，昨天是黃
  const again = buildDigest({ today: "2026-12-11", projects: [p], prevKeys: d.keys });
  assert.equal(again.changed, false);
  assert.ok(again.items.every((i) => !i.isNew));
});

test("buildDigest：沒有任何項目時不寄；第一次有紀錄（prevLevel 空）不算轉紅", () => {
  assert.equal(buildDigest({ today: "2026-12-11", projects: [mk("b", [])] }).changed, false);
  const p = mk("c", [{ id: "x", name: "x", kind: "task", start: "2026-11-02", end: "2026-11-03", completed: false }], null);
  assert.equal(buildDigest({ today: "2026-12-11", projects: [p] }).turnedRed.length, 0);
});

test("digestEmail：專案名稱會跳脫 HTML", () => {
  const p = mk("<b>", [{ id: "x", name: "<script>", kind: "task", start: "2026-12-01", end: "2026-12-03", completed: false }]);
  const d = buildDigest({ today: "2026-12-11", projects: [p] });
  const { html, subject } = digestEmail({ picName: "Jim", today: "2026-12-11", digest: d, projects: [p], dashboard: "https://example.test" });
  assert.ok(!html.includes("<script>"));
  assert.match(subject, /件事要處理/);
});
