import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCalendar } from './dates.js';
import { planTemplate } from './template.js';
import { normalizeTask } from './tree.js';
import {
  selectionFromInfo, selectableModules, applicableTemplates, duplicateStageNames, buildApplyPayload, applyTemplate,
} from './templateApply.js';

const ACA = JSON.parse(readFileSync(new URL('./templates/aca.json', import.meta.url), 'utf8'));
const hol = (days) => days.map((day) => ({ day, kind: 'holiday' }));
const CAL = buildCalendar({ regionRows: hol(['2026-12-25', '2027-01-01']), coveredYears: [2026, 2027] });
const PID = '11111111-1111-4111-8111-111111111111';

const plan = (selection = { products: ['ACA'], integrations: ['PBX'] }) =>
  planTemplate({ templates: [ACA], selection, mode: 'forward', kickoff: '2026-12-14', cal: CAL });
const mkIds = (p) => new Map(p.rows.map((r, i) => [r.key, `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`]));

test('selectionFromInfo：缺值時給空陣列，且是複本', () => {
  assert.deepEqual(selectionFromInfo(undefined), { products: [], integrations: [] });
  const info = { products: ['ACA'], integrations: ['PBX'] };
  const s = selectionFromInfo(info);
  s.products.push('AVA');
  assert.deepEqual(info.products, ['ACA']);
});

test('selectableModules／applicableTemplates：ACA 範本列出 ACA、壓測、TMSP、GW、SITECHAT、KMS、XVIEWER、客製開發與 PBX；沒選任何一個就不適用', () => {
  assert.deepEqual(selectableModules([ACA]), { products: ['ACA', '壓測', 'TMSP', 'GW', 'SITECHAT', 'KMS', 'XVIEWER', '客製開發'], integrations: ['PBX'] });
  assert.equal(applicableTemplates([ACA], { products: ['ACA'] }).length, 1);
  assert.equal(applicableTemplates([ACA], { products: ['aca'] }).length, 1);
  assert.equal(applicableTemplates([ACA], { products: ['AVA'], integrations: ['PBX'] }).length, 0);
  assert.equal(applicableTemplates([ACA], {}).length, 0);
});

test('buildApplyPayload（空專案）：階段在前、sort_order 10 起、相依數量與計畫一致、不帶 project_id', () => {
  const p = plan(), ids = mkIds(p);
  const out = buildApplyPayload({ plan: p, projectId: PID, ids, existing: [] });
  assert.equal(out.mode, 'empty');
  assert.equal(out.stageCount, 6);
  assert.equal(out.itemCount, 20);
  assert.equal(out.rows.length, 26);
  assert.equal(out.deps.length, p.deps.length);
  // 階段（沒有 parent_id）全部排在前面，parent 一定先於子項目
  const seen = new Set();
  for (const r of out.rows) { if (r.parent_id) assert.ok(seen.has(r.parent_id), `${r.name} 的上層要先寫入`); seen.add(r.id); }
  assert.ok(out.rows.every((r) => !('project_id' in r) && !('start_constraint' in r)));
  const phases = out.rows.filter((r) => r.kind === 'phase');
  assert.deepEqual(phases.map((r) => r.sort_order), [10, 20, 30, 40, 50, 60]);
  assert.deepEqual(phases.map((r) => r.name), ['啟動', '資料收集', '設定與開發', '串接', '測試與 UAT', '上線']);
  // 階段不帶日期
  assert.ok(phases.every((r) => r.period_start === null && r.period_end === null && r.deadline === null));
  // 同一階段內的項目 sort_order 為 10, 20, …
  const stage = phases.find((r) => r.name === '設定與開發');
  const kids = out.rows.filter((r) => r.parent_id === stage.id);
  assert.deepEqual(kids.map((r) => r.sort_order), kids.map((_, i) => (i + 1) * 10));
});

test('buildApplyPayload：里程碑只有 deadline、任務有起訖與工作日數、客戶可見與負責方對應', () => {
  const p = plan(), ids = mkIds(p);
  const out = buildApplyPayload({ plan: p, projectId: PID, ids, existing: [] });
  const byName = (n) => out.rows.find((r) => r.name === n);
  const kick = byName('專案啟動（Kick-off）');
  assert.equal(kick.kind, 'milestone');
  assert.equal(kick.type, 'deadline');
  assert.equal(kick.deadline, '2026-12-14');
  assert.equal(kick.period_start, null);
  assert.equal(kick.duration_wd, null);
  const aca = ACA.items.find((i) => i.id === 'ACA03');
  const t = out.rows.find((r) => r.name === aca.name);
  assert.equal(t.type, 'period');
  assert.equal(t.duration_wd, aca.days);
  assert.equal(t.is_internal, true); // ACA03 對客戶隱藏
  assert.equal(t.progress, 0);
  assert.equal(t.completed, false);
});

test('buildApplyPayload（附加）：階段接在既有最上層項目之後，既有項目不出現在內容裡，相依只含新項目', () => {
  const existing = [
    normalizeTask({ id: 'e1', project_id: PID, name: '舊階段', kind: 'phase', type: 'period', sort_order: 10, parent_id: null }),
    normalizeTask({ id: 'e2', project_id: PID, name: '舊里程碑', kind: 'milestone', type: 'deadline', deadline: '2026-12-01', sort_order: 30, parent_id: null }),
  ];
  const p = plan(), ids = mkIds(p);
  const out = buildApplyPayload({ plan: p, projectId: PID, ids, existing });
  assert.equal(out.mode, 'append');
  const phases = out.rows.filter((r) => r.kind === 'phase');
  assert.equal(phases[0].sort_order, 40); // 最大 30 + 10
  assert.equal(phases.at(-1).sort_order, 40 + 5 * 10);
  const newIds = new Set(out.rows.map((r) => r.id));
  assert.ok(!newIds.has('e1') && !newIds.has('e2'));
  assert.ok(out.deps.every((d) => newIds.has(d.predecessor_id) && newIds.has(d.successor_id)));
});

test('buildApplyPayload：只選 ACA（沒有 PBX）→ 少一個階段與兩個項目，相依仍然完整', () => {
  const p = plan({ products: ['ACA'], integrations: [] }), ids = mkIds(p);
  const out = buildApplyPayload({ plan: p, projectId: PID, ids, existing: [] });
  assert.equal(out.itemCount, 18);
  assert.equal(out.stageCount, 5);
  assert.ok(!out.rows.some((r) => r.kind === 'phase' && r.name === '串接'));
  const idset = new Set(out.rows.map((r) => r.id));
  assert.ok(out.deps.every((d) => idset.has(d.predecessor_id) && idset.has(d.successor_id)));
});

test('buildApplyPayload：缺 id 時明確報錯', () => {
  const p = plan(), ids = mkIds(p);
  ids.delete(p.rows[0].key);
  assert.throws(() => buildApplyPayload({ plan: p, projectId: PID, ids, existing: [] }), /缺少/);
  const p2 = plan(), ids2 = mkIds(p2);
  ids2.delete(p2.deps[0].pred);
  assert.throws(() => buildApplyPayload({ plan: p2, projectId: PID, ids: ids2, existing: [] }), /缺少|找不到/);
});

test('duplicateStageNames：只比對最上層的階段名稱', () => {
  const existing = [
    normalizeTask({ id: 'a', project_id: PID, name: '啟動', kind: 'phase', type: 'period', sort_order: 10, parent_id: null }),
    normalizeTask({ id: 'b', project_id: PID, name: '串接', kind: 'task', type: 'period', period_start: '2026-12-01', period_end: '2026-12-02', sort_order: 20, parent_id: null }),
  ];
  assert.deepEqual(duplicateStageNames(plan().stages, existing), ['啟動']);
  assert.deepEqual(duplicateStageNames(plan().stages, []), []);
});

test('applyTemplate：呼叫 RPC 並回傳資料列；錯誤時 throw、不回傳半套', async () => {
  const p = plan(), ids = mkIds(p);
  const payload = buildApplyPayload({ plan: p, projectId: PID, ids, existing: [] });
  let seen;
  const ok = { rpc: async (name, args) => { seen = { name, args }; return { data: { tasks: [{ id: 'x' }], deps: [] }, error: null }; } };
  const res = await applyTemplate(ok, PID, payload);
  assert.equal(seen.name, 'schedule_apply_template');
  assert.equal(seen.args.p_project_id, PID);
  assert.equal(seen.args.p_rows.length, 26);
  assert.deepEqual(res.tasks, [{ id: 'x' }]);
  const bad = { rpc: async () => ({ data: null, error: { message: 'duplicate key' } }) };
  await assert.rejects(() => applyTemplate(bad, PID, payload), /duplicate key/);
  const odd = { rpc: async () => ({ data: {}, error: null }) };
  await assert.rejects(() => applyTemplate(odd, PID, payload), /不完整/);
});
