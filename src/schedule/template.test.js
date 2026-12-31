import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCalendar } from './dates.js';
import { buildDbRow } from './taskModel.js';
import {
  validateTemplate, moduleSelected, expandTemplates, scheduleForward, scheduleBackward, toTaskRows, planTemplate,
} from './template.js';

const ACA = JSON.parse(readFileSync(new URL('./templates/aca.json', import.meta.url), 'utf8'));
const hol = (days) => days.map((day) => ({ day, kind: 'holiday' }));
const CAL = buildCalendar({ regionRows: hol(['2026-12-25', '2027-01-01']), coveredYears: [2026, 2027] });
const SEL = { products: ['ACA'], integrations: ['PBX'] };

const mkTpl = (items, extra = {}) => ({
  id: 't', name: 't', version: 1, kickoffId: 'K', goLiveId: 'G',
  stages: [], items: [
    { id: 'K', module: '核心', stage: 'S0', name: 'kick', kind: 'milestone', days: null, preds: [], owner: '', customerVisible: true, condition: null, note: '' },
    ...items,
    { id: 'G', module: '核心', stage: 'S9', name: 'live', kind: 'milestone', days: null, preds: [{ ref: items.at(-1)?.id ?? 'K', lag: 0 }], owner: '', customerVisible: true, condition: null, note: '' },
  ], ...extra,
});
const task = (id, stage, days, preds, module = '核心', over = {}) => ({
  id, module, stage, name: id, kind: 'task', days, preds: preds.map(([ref, lag = 0]) => ({ ref, lag })),
  owner: '', customerVisible: true, condition: null, note: '', ...over,
});

test('ACA 範本檔：通過驗證，沒有錯誤也沒有警告', () => {
  const { errors, warnings } = validateTemplate(ACA);
  assert.deepEqual(errors, []); assert.deepEqual(warnings, []);
  assert.equal(ACA.items.length, 58);
  assert.ok(!ACA.items.some((i) => i.id === 'ACA04'), 'KMS 使用者權限設定已移到 KMS 模組，ACA04 不再使用');
});

// 第三版加入的可加選模組（KMS、XViewer、客製開發、壓測）。沒加選時，ACA 的日期要和第二版一樣。
test('ACA 範本：沒加選新模組時的項目與相依（ACA04 移除、新增 ACA14 與 Training，沒有多出的相依）', () => {
  const only = expandTemplates(ACA, { products: ['ACA'], integrations: [] });
  assert.equal(only.items.length, 18);
  const byId = new Map(only.items.map((i) => [i.id, i]));
  assert.deepEqual(byId.get('ACA08').preds.map((p) => p.pred).sort(), ['ACA03', 'ACA05', 'ACA07', 'ACA14']);
  assert.deepEqual(byId.get('ACA11').preds.map((p) => p.pred).sort(), ['ACA06', 'ACA10']);
  assert.deepEqual(byId.get('ACA03').preds.map((p) => p.pred).sort(), ['ACA01', 'ACA02']);
  assert.deepEqual(byId.get('ACA14').preds.map((p) => p.pred).sort(), ['ACA01', 'ACA02']);
  assert.deepEqual(byId.get('CORE05').preds, [{ pred: 'ACA13', lag: 0 }]);
  assert.deepEqual(byId.get('CORE02').preds, [{ pred: 'CORE05', lag: -1 }]);
  for (const it of only.items) if (it.id !== 'CORE02') assert.ok(it.preds.every((p) => p.lag === 0), `${it.id} 不該有延遲`);
  assert.equal(only.items.reduce((n, i) => n + i.preds.length, 0), 27);
  const pbx = expandTemplates(ACA, SEL);
  assert.equal(pbx.items.length, 20);
  assert.equal(pbx.items.reduce((n, i) => n + i.preds.length, 0), 30); // v6：PBX01 少 3 條、PBX02 多 1 條
});

test('ACA 範本：各模組加選後的項目數，ACA08／ACA11 的前置，與階段順序', () => {
  const count = (products, integrations = []) => expandTemplates(ACA, { products, integrations }).items.length;
  assert.equal(count(['ACA']), 18);
  assert.equal(count(['ACA', 'KMS']), 22);
  assert.equal(count(['ACA', 'XViewer']), 21);
  assert.equal(count(['ACA', '客製開發']), 23);
  assert.equal(count(['ACA', '壓測']), 30);
  const all = expandTemplates(ACA, { products: ['ACA', 'KMS', 'XViewer', '客製開發', '壓測'], integrations: ['PBX'] });
  assert.equal(all.items.length, 44);
  assert.deepEqual(all.stages.map((s) => s.name), ['啟動', '資料收集', '設定與開發', '客製開發', '串接', '壓測與 Review', '測試與 UAT', '上線']);
  const byId = new Map(all.items.map((i) => [i.id, i]));
  assert.deepEqual(byId.get('ACA08').preds.map((p) => p.pred).sort(), ['ACA03', 'ACA05', 'ACA07', 'ACA14', 'KMS04', 'ST12', 'XV03']);
  assert.deepEqual(byId.get('ACA11').preds.map((p) => p.pred).sort(), ['ACA06', 'ACA10', 'CD05']);
  assert.deepEqual(byId.get('ST04').preds, [{ pred: 'ST03', lag: -1 }]);
  assert.deepEqual(byId.get('ST06').preds.map((p) => p.pred).sort(), ['ST04', 'ST05']);
  // 加選壓測時，「資料收集」前置會多包含 ST01，不影響日期
  assert.deepEqual(byId.get('ACA03').preds.map((p) => p.pred).sort(), ['ACA01', 'ACA02', 'ST01']);
});

test('正推：ACA＋PBX＋全部加選模組，kick-off 2026-12-14，日期與手算一致（共 48 個工作日）', () => {
  const ex = expandTemplates(ACA, { products: ['ACA', 'KMS', 'XViewer', '客製開發', '壓測'], integrations: ['PBX'] });
  const r = scheduleForward({ items: ex.items, kickoffId: ex.kickoffId, goLiveId: ex.goLiveId, kickoff: '2026-12-14', cal: CAL });
  const want = {
    KMS04: ['2026-12-16', '2026-12-18'], XV03: ['2026-12-21', '2026-12-21'],
    CD03: ['2026-12-21', '2026-12-31'], CD05: ['2027-01-07', '2027-01-12'],
    ST02: ['2026-12-30', '2026-12-31'], ST03: ['2027-01-04', '2027-01-04'], ST04: ['2027-01-04', '2027-01-05'],
    ST06: ['2027-01-06', '2027-01-06'], ST08: ['2027-01-11', '2027-01-11'], ST12: ['2027-01-18', '2027-01-19'],
    ACA14: ['2026-12-22', '2026-12-29'], ACA08: ['2027-01-20', '2027-01-22'], ACA11: ['2027-02-02', '2027-02-04'],
    CORE05: ['2027-02-15', '2027-02-15'], CORE02: ['2027-02-15', '2027-02-17'], CORE04: ['2027-02-19', '2027-02-19'],
  };
  for (const [id, [start, end]] of Object.entries(want)) assert.deepEqual([r.byId.get(id).start, r.byId.get(id).end], [start, end], id);
  assert.equal(r.totalWd, 48);
  // 客製開發在第二輪 UAT 之前就做完，有浮動；壓測在關鍵路徑上
  assert.ok(!r.critical.has('CD05') && r.slack.get('CD05') > 0);
  assert.ok(['ST02', 'ST12', 'ACA08'].every((id) => r.critical.has(id)));
});

test('validateTemplate：編號重複、不存在的前置、前置指向自己的階段、任務沒天數、里程碑填了天數、循環、kickoff 不是里程碑', () => {
  const base = () => mkTpl([task('A', 'S1', 2, [['K']]), task('B', 'S1', 2, [['A']])]);
  assert.deepEqual(validateTemplate(base()).errors, []);
  const dup = base(); dup.items.push({ ...dup.items[1] });
  assert.ok(validateTemplate(dup).errors.some((e) => e.includes('編號重複')));
  const unk = base(); unk.items[1].preds.push({ ref: 'ZZZ', lag: 0 });
  assert.ok(validateTemplate(unk).errors.some((e) => e.includes('ZZZ')));
  const selfStage = base(); selfStage.items[1].preds = [{ ref: 'S1', lag: 0 }];
  assert.ok(validateTemplate(selfStage).errors.some((e) => e.includes('自己所在的階段')));
  const noDays = base(); noDays.items[1].days = null;
  assert.ok(validateTemplate(noDays).errors.some((e) => e.includes('工作日數')));
  const msDays = base(); msDays.items[0].days = 3;
  assert.ok(validateTemplate(msDays).errors.some((e) => e.includes('里程碑不填')));
  const cyc = base(); cyc.items[1].preds = [{ ref: 'B', lag: 0 }]; // A 接在 B 之後，B 接在 A 之後
  assert.ok(validateTemplate(cyc).errors.some((e) => e.includes('循環')));
  const badKick = base(); badKick.kickoffId = 'A';
  assert.ok(validateTemplate(badKick).errors.some((e) => e.includes('kickoffId')));
  const cond = base(); cond.items[1].condition = '客戶有 3CX';
  assert.ok(validateTemplate(cond).warnings.some((w) => w.includes('適用條件')));
});

test('moduleSelected：核心一律；產品比對代碼（不分大小寫）；串接-X 比對串接', () => {
  assert.equal(moduleSelected('核心', {}), true);
  assert.equal(moduleSelected('ACA', { products: ['aca'] }), true);
  assert.equal(moduleSelected('ACA', { products: ['AVA'] }), false);
  assert.equal(moduleSelected('串接-PBX', { integrations: ['PBX'] }), true);
  assert.equal(moduleSelected('串接-PBX', { products: ['PBX'] }), false);
  assert.equal(moduleSelected('串接-PMS', { integrations: ['PBX'] }), false);
});

test('expandTemplates：ACA＋PBX 全部納入，階段順序依第一次出現，階段名稱前置展開成項目', () => {
  const ex = expandTemplates(ACA, SEL);
  assert.equal(ex.items.length, 20);
  assert.deepEqual(ex.stages.map((s) => s.name), ['啟動', '資料收集', '設定與開發', '串接', '測試與 UAT', '上線']);
  const byId = new Map(ex.items.map((i) => [i.id, i]));
  assert.deepEqual(byId.get('ACA03').preds.map((p) => p.pred).sort(), ['ACA01', 'ACA02']);
  assert.deepEqual(byId.get('PBX01').preds, []);
  assert.deepEqual(byId.get('PBX02').preds.map((p) => p.pred).sort(), ['ACA03', 'ACA05', 'ACA07', 'PBX01']);
  assert.deepEqual(byId.get('ACA06').preds.map((p) => p.pred).sort(), ['PBX01', 'PBX02']);
  assert.deepEqual(byId.get('ACA08').preds.map((p) => p.pred).sort(), ['ACA03', 'ACA05', 'ACA07', 'ACA14']); // 不含 ACA06
  assert.deepEqual(byId.get('ACA11').preds.map((p) => p.pred).sort(), ['ACA06', 'ACA10']);
  assert.deepEqual(ex.warnings, []);
});

test('expandTemplates：沒選 PBX 串接時，接在串接之後的項目改接串接的前置（接力），不會掉到專案起點', () => {
  const ex = expandTemplates(ACA, { products: ['ACA'], integrations: [] });
  assert.equal(ex.items.length, 18);
  assert.ok(!ex.items.some((i) => i.id.startsWith('PBX')));
  const aca06 = ex.items.find((i) => i.id === 'ACA06');
  assert.deepEqual(aca06.preds.map((p) => p.pred).sort(), ['ACA03', 'ACA05', 'ACA07']);
  assert.deepEqual(ex.warnings, []);
});

test('expandTemplates：只選別的產品時，ACA 模組整個略過，後續接力到核心', () => {
  const ex = expandTemplates(ACA, { products: ['AVA'], integrations: [] });
  assert.deepEqual(ex.items.map((i) => i.id), ['CORE01', 'CORE05', 'CORE02', 'CORE03', 'CORE04']);
  assert.deepEqual(ex.items.find((i) => i.id === 'CORE05').preds, [{ pred: 'CORE01', lag: 0 }]);
  assert.deepEqual(ex.items.find((i) => i.id === 'CORE02').preds, [{ pred: 'CORE05', lag: -1 }]);
});

test('接力時延遲相加；同一個前置出現多次取最大延遲', () => {
  const t = mkTpl([
    task('X', 'S1', 2, [['K', 3]], 'ACA'),         // X 被略過
    task('Y', 'S2', 2, [['X', 2], ['K', 1]]),      // Y 接 X（延遲 2）與 K（延遲 1）
  ]);
  const ex = expandTemplates(t, { products: [] });
  const y = ex.items.find((i) => i.id === 'Y');
  assert.deepEqual(y.preds, [{ pred: 'K', lag: 5 }]); // 3 + 2 = 5，大於直接接 K 的 1
});

test('多份範本合併：相同編號只出現一次（共用里程碑），前置聯集；內容不一致報錯', () => {
  const a = mkTpl([task('A1', 'S1', 2, [['K']], 'ACA')], { id: 'a' });
  const b = mkTpl([task('B1', 'S1', 3, [['K']], 'AVA')], { id: 'b' });
  const ex = expandTemplates([a, b], { products: ['ACA', 'AVA'] });
  assert.equal(ex.items.filter((i) => i.id === 'K').length, 1);
  assert.equal(ex.items.filter((i) => i.id === 'G').length, 1);
  assert.ok(ex.items.find((i) => i.id === 'G').preds.map((p) => p.pred).sort().join() === 'A1,B1'); // 兩份的前置合併
  const c = mkTpl([task('B1', 'S1', 3, [['K']], 'AVA')], { id: 'c' });
  c.items[0].name = '不同名稱';
  assert.throws(() => expandTemplates([a, c], { products: ['ACA'] }), /不一致/);
  const d = mkTpl([task('B1', 'S1', 3, [['K']], 'AVA')], { id: 'd', kickoffId: 'K', goLiveId: 'K' }); // 里程碑，但與 a 的 goLiveId 不同
  assert.throws(() => expandTemplates([a, d], { products: ['ACA'] }), /kickoffId／goLiveId/);
});

test('正推：ACA＋PBX，kick-off 2026-12-14，跨週末與 12/25、1/1 假日，與獨立試算的日期一致', () => {
  const ex = expandTemplates(ACA, SEL);
  const r = scheduleForward({ items: ex.items, kickoffId: ex.kickoffId, goLiveId: ex.goLiveId, kickoff: '2026-12-14', cal: CAL });
  const want = {
    CORE01: ['2026-12-14', '2026-12-14'], ACA01: ['2026-12-15', '2026-12-21'], ACA02: ['2026-12-15', '2026-12-21'],
    ACA03: ['2026-12-22', '2026-12-29'], ACA14: ['2026-12-22', '2026-12-29'], ACA05: ['2026-12-22', '2026-12-29'], ACA07: ['2026-12-22', '2026-12-29'],
    PBX01: ['2026-12-14', '2026-12-18'], PBX02: ['2026-12-30', '2027-01-06'], ACA08: ['2026-12-30', '2027-01-04'],
    ACA06: ['2027-01-07', '2027-01-13'], ACA09: ['2027-01-05', '2027-01-11'], ACA10: ['2027-01-12', '2027-01-12'],
    ACA11: ['2027-01-14', '2027-01-18'], ACA12: ['2027-01-19', '2027-01-25'], ACA13: ['2027-01-26', '2027-01-26'],
    CORE05: ['2027-01-27', '2027-01-27'], CORE02: ['2027-01-27', '2027-01-29'], CORE03: ['2027-02-01', '2027-02-01'], CORE04: ['2027-02-02', '2027-02-02'],
  };
  for (const [id, [s, e]] of Object.entries(want)) assert.deepEqual([r.byId.get(id).start, r.byId.get(id).end], [s, e], id);
  assert.equal(r.finish, '2027-02-02'); assert.equal(r.totalWd, 35); assert.equal(r.kickoff, '2026-12-14');
});

test('正推：kick-off 落在週末會順延到下一個工作日；沒有前置的項目都從 kick-off 起算', () => {
  const ex = expandTemplates(ACA, SEL);
  const r = scheduleForward({ items: ex.items, kickoffId: ex.kickoffId, goLiveId: ex.goLiveId, kickoff: '2026-12-12', cal: CAL }); // 週六
  assert.equal(r.kickoff, '2026-12-14');
  const t = mkTpl([task('A', 'S1', 2, [['K']]), task('B', 'S1', 2, [])]); // B 沒有前置
  const ex2 = expandTemplates(t, { products: [] });
  const r2 = scheduleForward({ items: ex2.items, kickoffId: 'K', goLiveId: 'G', kickoff: '2026-12-14', cal: CAL });
  assert.equal(r2.byId.get('B').start, '2026-12-14');
});

test('正推：關鍵路徑含 PBX 與 ACA06（它讓第二輪 UAT 晚一天），第一輪 UAT 與修正各有 1 個工作日浮動', () => {
  const ex = expandTemplates(ACA, SEL);
  const r = scheduleForward({ items: ex.items, kickoffId: ex.kickoffId, goLiveId: ex.goLiveId, kickoff: '2026-12-14', cal: CAL });
  for (const id of ['CORE01', 'ACA01', 'ACA02', 'ACA03', 'ACA07', 'PBX02', 'ACA06', 'ACA11', 'ACA12', 'ACA13', 'CORE02', 'CORE03', 'CORE04']) assert.ok(r.critical.has(id), id);
  assert.ok(!r.critical.has('PBX01')); // 從 Kick-off 就開始，不影響上線日
  for (const id of ['ACA08', 'ACA09', 'ACA10']) { assert.ok(!r.critical.has(id), id); assert.equal(r.slack.get(id), 1, id); }
});

test('倒推：上線 2027-03-31，最晚 kick-off 2027-02-11（35 個工作日），再從該日正推剛好回到上線日', () => {
  const ex = expandTemplates(ACA, SEL);
  const b = scheduleBackward({ items: ex.items, goLiveId: ex.goLiveId, goLive: '2027-03-31', notBefore: '2026-12-09', cal: CAL });
  assert.equal(b.goLive, '2027-03-31'); assert.equal(b.latestKickoff, '2027-02-11');
  assert.equal(b.feasibility.requiredWd, 35); assert.equal(b.feasibility.ok, true); assert.equal(b.feasibility.shortfallWd, 0);
  const f = scheduleForward({ items: ex.items, kickoffId: ex.kickoffId, goLiveId: ex.goLiveId, kickoff: b.latestKickoff, cal: CAL });
  assert.equal(f.finish, '2027-03-31');
  // 倒推的每一項都不早於正推（倒推是最晚日期）
  for (const [id, d] of b.byId) assert.ok(d.start >= f.byId.get(id).start, id);
  // 關鍵路徑上的項目兩邊日期相同
  for (const id of f.critical) assert.deepEqual(b.byId.get(id), f.byId.get(id), id);
});

test('倒推：起點早於 notBefore 就不可行，回報不足的工作日；剛好等於則可行', () => {
  const ex = expandTemplates(ACA, SEL);
  const run = (goLive, notBefore) => scheduleBackward({ items: ex.items, goLiveId: ex.goLiveId, goLive, notBefore, cal: CAL });
  // 上線 2027-01-20：從 2026-12-09 起只有 29 個工作日（12/25、1/1 休），需要 35 個 → 差 6 個
  const tight = run('2027-01-20', '2026-12-09');
  assert.equal(tight.feasibility.ok, false);
  assert.equal(tight.feasibility.requiredWd, 35);
  assert.equal(tight.feasibility.availableWd, 29);
  assert.equal(tight.feasibility.shortfallWd, 6);
  const exact = run('2027-03-31', '2027-02-11');
  assert.equal(exact.feasibility.ok, true);
  const oneShort = run('2027-03-31', '2027-02-12');
  assert.equal(oneShort.feasibility.ok, false); assert.equal(oneShort.feasibility.shortfallWd, 1);
  const noCheck = run('2027-03-31', undefined);
  assert.equal(noCheck.feasibility.ok, true);
});

test('倒推：上線日不是工作日時往前對齊；沒有後續的支線項目也對齊上線日', () => {
  const t = mkTpl([task('A', 'S1', 2, [['K']]), task('SIDE', 'S1', 3, [['K']])]);
  t.items.find((i) => i.id === 'G').preds = [{ ref: 'A', lag: 0 }]; // SIDE 沒有後續
  const ex = expandTemplates(t, { products: [] });
  const b = scheduleBackward({ items: ex.items, goLiveId: 'G', goLive: '2027-01-03', cal: CAL }); // 週日 → 1/1 假日、1/2 週六 → 往前到 12/31
  assert.equal(b.goLive, '2026-12-31');
  assert.equal(b.byId.get('SIDE').end, '2026-12-31');
});

test('負延遲與正延遲：正推與倒推方向一致', () => {
  const t = mkTpl([task('A', 'S1', 3, [['K']]), task('B', 'S1', 2, [['A', 2]]), task('C', 'S1', 2, [['A', -1]])]);
  t.items.find((i) => i.id === 'G').preds = [{ ref: 'B', lag: 0 }, { ref: 'C', lag: 0 }];
  const ex = expandTemplates(t, { products: [] });
  const f = scheduleForward({ items: ex.items, kickoffId: 'K', goLiveId: 'G', kickoff: '2027-03-01', cal: CAL });
  // K 3/1；A 3/2–3/4；B 起於 A 完成後第 1+2=3 個工作日 → 3/9–3/10；C 延遲 -1 → 起於 A 完成日當天 3/4–3/5
  assert.deepEqual(f.byId.get('A'), { start: '2027-03-02', end: '2027-03-04' });
  assert.deepEqual(f.byId.get('B'), { start: '2027-03-09', end: '2027-03-10' });
  assert.deepEqual(f.byId.get('C'), { start: '2027-03-04', end: '2027-03-05' });
  const b = scheduleBackward({ items: ex.items, goLiveId: 'G', goLive: f.finish, cal: CAL });
  const f2 = scheduleForward({ items: ex.items, kickoffId: 'K', goLiveId: 'G', kickoff: b.latestKickoff, cal: CAL });
  assert.equal(f2.finish, f.finish);
});

test('toTaskRows：階段列在前（可見性預設可見、不帶日期）、項目帶階段 parentKey 與同層排序；ACA03～07 為內部；相依 key 對得上', () => {
  const ex = expandTemplates(ACA, SEL);
  const f = scheduleForward({ items: ex.items, kickoffId: ex.kickoffId, goLiveId: ex.goLiveId, kickoff: '2026-12-14', cal: CAL });
  const { rows, deps } = toTaskRows(ex, f.byId);
  const phases = rows.filter((r) => r.kind === 'phase');
  assert.deepEqual(phases.map((p) => p.name), ['啟動', '資料收集', '設定與開發', '串接', '測試與 UAT', '上線']);
  assert.ok(phases.every((p) => p.isInternal === false && p.start === '' && p.parentKey === null));
  assert.deepEqual(phases.map((p) => p.sortOrder), [1, 2, 3, 4, 5, 6]);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const aca06 = byKey.get('ACA06');
  assert.equal(aca06.parentKey, 'stage:設定與開發'); assert.equal(aca06.isInternal, true);
  assert.equal(byKey.get('ACA08').isInternal, false);
  assert.deepEqual(['ACA03', 'ACA05', 'ACA06', 'ACA07', 'ACA14'].map((k) => byKey.get(k).sortOrder), [1, 2, 3, 4, 5]);
  assert.equal(byKey.get('CORE01').duration, ''); assert.equal(byKey.get('ACA01').duration, 5);
  assert.equal(byKey.get('ACA01').pic, '客戶');
  assert.ok(deps.every((d) => byKey.has(d.pred) && byKey.has(d.succ) && byKey.get(d.pred).kind !== 'phase' && byKey.get(d.succ).kind !== 'phase'));
  // 每個項目的前置都在相依表裡
  assert.equal(deps.length, ex.items.reduce((n, i) => n + i.preds.length, 0));
  // 可直接丟給 buildDbRow（3b 寫入前的轉換）
  for (const r of rows) {
    const db = buildDbRow(r, { projectId: 'p1', sortOrder: r.sortOrder, id: `id-${r.key}` });
    assert.equal(db.kind, r.kind); assert.equal(db.is_internal, r.isInternal);
    if (r.kind === 'task') { assert.equal(db.period_start, r.start); assert.equal(db.duration_wd, r.duration); }
    if (r.kind === 'milestone') { assert.equal(db.deadline, r.start); assert.equal(db.duration_wd, null); }
  }
});

test('planTemplate：正推、倒推、模式錯誤、缺日期、日曆涵蓋年份警告', () => {
  const fwd = planTemplate({ templates: ACA, selection: SEL, mode: 'forward', kickoff: '2026-12-14', cal: CAL });
  assert.equal(fwd.schedule.finish, '2027-02-02'); assert.equal(fwd.feasibility, null); assert.deepEqual(fwd.warnings, []);
  assert.equal(fwd.rows.length, 6 + 20);
  const bwd = planTemplate({ templates: ACA, selection: SEL, mode: 'backward', goLive: '2027-03-31', notBefore: '2026-12-09', cal: CAL });
  assert.equal(bwd.feasibility.ok, true); assert.equal(bwd.schedule.latestKickoff, '2027-02-11');
  assert.throws(() => planTemplate({ templates: ACA, selection: SEL, mode: 'forward', cal: CAL }), /kick-off/);
  assert.throws(() => planTemplate({ templates: ACA, selection: SEL, mode: 'backward', cal: CAL }), /上線日/);
  assert.throws(() => planTemplate({ templates: ACA, selection: SEL, mode: 'sideways', cal: CAL }), /mode/);
  const short = buildCalendar({ regionRows: hol(['2026-12-25']), coveredYears: [2026] });
  const w = planTemplate({ templates: ACA, selection: SEL, mode: 'forward', kickoff: '2026-12-14', cal: short });
  assert.deepEqual(w.warnings.find((x) => x.code === 'calendar-coverage').years, [2027]);
});

test('planTemplate：沒選到的模組不會出現在計畫；階段若全空就不產生階段列', () => {
  const p = planTemplate({ templates: ACA, selection: { products: ['AVA'] }, mode: 'forward', kickoff: '2026-12-14', cal: CAL });
  assert.deepEqual(p.rows.filter((r) => r.kind === 'phase').map((r) => r.name), ['啟動', '上線']);
  assert.equal(p.rows.length, 2 + 5);
});

test('ACA 範本：TMSP／GW／SiteChat 各自有獨立的測試與修正，只帶出選到的產品', () => {
  const ids = (products) => new Set(expandTemplates(ACA, { products, integrations: [] }).items.map((i) => i.id));
  assert.equal(ids(['ACA', 'TMSP']).size, 18 + 4);
  assert.equal(ids(['ACA', 'GW']).size, 18 + 6);
  assert.equal(ids(['ACA', 'SiteChat']).size, 18 + 4);
  assert.ok(!ids(['ACA', 'TMSP']).has('SC03'));
  const all = expandTemplates(ACA, { products: ['ACA', 'TMSP', 'GW', 'SiteChat'], integrations: [] });
  const byId = new Map(all.items.map((i) => [i.id, i]));
  for (const id of ['TMSP04', 'GW05', 'SC04']) assert.ok(byId.get('ACA10').preds.some((p) => p.pred === id), id);
  assert.ok(byId.get('CORE02').preds.some((p) => p.pred === 'GW06'));
});
