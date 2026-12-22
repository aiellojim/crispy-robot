import test from "node:test";
import assert from "node:assert/strict";
import { kpis, needsList, upcomingLaunches, regionSummary, sortProjects, addDays } from "./homeData.js";

const today = "2026-12-17";
const P = (id, info = {}, extra = {}) => ({ id, createdAt: "2026-11-01T00:00:00Z", tasks: [], ...extra, info: { name: id, region: "台灣", pic: "Jim", ...info } });
const pcts = { done: 100 };
const pctOf = (p) => pcts[p.id] ?? 40;

test("addDays crosses month", () => {
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  assert.equal(addDays(today, -7), "2026-12-10");
});

test("kpis values", () => {
  const list = [
    P("a", { batch1Deadline: "2026-12-12" }),             // overdue now, not a week ago
    P("b", { launchDate: "2026-12-20" }),                  // soon now and a week ago
    P("c", { launchDate: "2027-01-12" }),                  // soon now (26d), not a week ago (33d)
    P("done", { batch1Deadline: "2026-12-01" }),           // complete, never overdue
    P("new", {}, { createdAt: "2026-12-15T03:00:00Z" }),   // created this week
  ];
  const k = kpis(list, { today, pctOf });
  assert.equal(k.total.value, 5);
  assert.equal(k.overdue.value, 1);
  assert.equal(k.soon.value, 2);
  assert.equal(k.done.value, 1);
});

test("needsList orders red, yellow, then due by days, and fills who", () => {
  const list = [
    P("due", { launchDate: "2026-12-27" }),
    P("y", {}, { tasks: [{ type: "deadline", name: "簽約", deadline: "2026-12-18", completed: false }] }),
    P("r"),
  ];
  const healthById = {
    r: { level: "red", reasons: [{ level: "red", code: "stuck", text: "「FAQ」等客戶 7 個工作日" }], stuck: [{ name: "FAQ", waitingOn: "client", days: 7 }] },
    y: { level: "yellow", reasons: [{ level: "yellow", code: "batch", text: "第一批 3 天後到期" }], stuck: [] },
  };
  const out = needsList(list, { today, pctOf, healthById, waitingLabel: (v) => (v === "client" ? "客戶" : v) });
  assert.deepEqual(out.map((i) => [i.projId, i.level, i.more]), [["r", "red", 0], ["y", "yellow", 1], ["due", "due", 0]]);
  assert.equal(out[0].who, "客戶");
  assert.equal(out[2].days, 10);
});

test("needsList skips completed projects", () => {
  const out = needsList([P("done", { launchDate: "2026-12-18" })], { today, pctOf, healthById: { done: { level: "red", reasons: [{ level: "red", code: "golive", text: "x" }] } } });
  assert.equal(out.length, 0);
});

test("upcomingLaunches keeps 0-27 days sorted", () => {
  const list = [P("x", { launchDate: "2027-01-14" }), P("y", { launchDate: "2026-12-17" }), P("z", { launchDate: "2027-01-13" }), P("old", { launchDate: "2026-12-16" })];
  assert.deepEqual(upcomingLaunches(list, { today }).map((u) => [u.projId, u.days]), [["y", 0], ["z", 27]]);
});

test("regionSummary takes the worst level per region", () => {
  const list = [P("a"), P("b"), P("c", { region: "其他", regionOther: "泰國" })];
  const s = regionSummary(list, { healthById: { b: { level: "yellow" } } });
  assert.deepEqual(s, [{ region: "台灣", count: 2, level: "yellow" }, { region: "泰國", count: 1, level: "green" }]);
});

test("sortProjects puts empty values last in both directions", () => {
  const list = [P("a", { launchDate: "" }), P("b", { launchDate: "2027-01-01" }), P("c", { launchDate: "2026-12-20" })];
  assert.deepEqual(sortProjects(list, { key: "launch", dir: 1, pctOf }).map((p) => p.id), ["c", "b", "a"]);
  assert.deepEqual(sortProjects(list, { key: "launch", dir: -1, pctOf }).map((p) => p.id), ["b", "c", "a"]);
  const hb = { b: { level: "red" }, c: { level: "yellow" } };
  assert.deepEqual(sortProjects(list, { key: "health", dir: -1, pctOf, healthById: hb }).map((p) => p.id), ["b", "c", "a"]);
});

test('regionDetail：各燈號數、最急的專案在前', async () => {
  const { regionDetail } = await import('./homeData.js');
  const P = (id, region, launchDate) => ({ id, info: { name: id, region, launchDate } });
  const [r] = regionDetail([P('a', '台灣', '2027-01-01'), P('b', '台灣', '2027-02-01')], { healthById: { b: { level: 'red' } } });
  assert.deepEqual([r.count, r.red, r.yellow, r.green, r.level], [2, 1, 0, 1, 'red']);
  assert.equal(r.projects[0].id, 'b');
});
test('launchLanes：過期批次標 late，已完成的專案不標', async () => {
  const { launchLanes } = await import('./homeData.js');
  const p = { id: 'a', info: { name: 'a', region: '台灣', launchDate: '2026-12-30', batch1Deadline: '2026-12-20', batch2Deadline: '2026-12-25' } };
  const [l] = launchLanes([p], { today: '2026-12-22', pctOf: () => 40 });
  assert.deepEqual(l.marks.map((m) => [m.label, m.days, m.late]), [['第一批', -2, true], ['第二批', 3, false]]);
  assert.deepEqual(launchLanes([p], { today: '2026-12-22', pctOf: () => 100 })[0].marks.map((m) => m.label), ['第二批']);
});
