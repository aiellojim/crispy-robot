// 套用範本（Phase 3b）：把 template.js 的計畫（planTemplate）變成要寫進資料庫的內容，並呼叫單一交易 RPC。
// 純函式＋一個寫入函式（db 由呼叫端傳入），不碰 React；畫面在 TemplateDialog.jsx。
//
// 兩種模式（由專案現況決定，不是使用者選的）：
//   empty：專案還沒有任何時程項目 → 階段從 sort_order 10 起；
//   append：專案已有項目 → 新階段接在最上層既有項目之後（同層最大 sort_order + 10），既有項目一律不動，
//           相依只建立在新項目之間（不會接到既有項目上）。

import { buildDbRow, nextSortOrder } from './taskModel.js';

/** 專案資訊 → 範本選擇。 */
export function selectionFromInfo(info) {
  return { products: [...(info?.products ?? [])], integrations: [...(info?.integrations ?? [])] };
}

/**
 * 範本裡出現的「可選模組」：產品代碼與串接。畫面用來列出勾選框（核心不列，一律納入）。
 * @returns {{ products: string[], integrations: string[] }}
 */
export function selectableModules(templates) {
  const products = new Set(), integrations = new Set();
  for (const t of templates) {
    for (const it of t.items ?? []) {
      const m = String(it.module).trim();
      if (m === '核心') continue;
      const mm = /^串接[-－—]\s*(.+)$/.exec(m);
      if (mm) integrations.add(mm[1].trim().toUpperCase());
      else products.add(m.toUpperCase());
    }
  }
  return { products: [...products], integrations: [...integrations] };
}

/** 依選擇挑出適用的範本：至少有一個被選到的產品模組。 */
export function applicableTemplates(templates, selection) {
  const sel = new Set((selection?.products ?? []).map((p) => String(p).trim().toUpperCase()));
  return templates.filter((t) => (t.items ?? []).some((it) => {
    const m = String(it.module).trim();
    return m !== '核心' && !/^串接[-－—]/.test(m) && sel.has(m.toUpperCase());
  }));
}

/** 現有最上層項目裡，與即將新增的階段同名者（只提醒，不阻擋）。 */
export function duplicateStageNames(stages, existingItems) {
  const have = new Set((existingItems ?? []).filter((i) => !i.parentId && i.kind === 'phase').map((i) => i.name.trim()));
  return stages.map((s) => s.name).filter((n) => have.has(n.trim()));
}

/**
 * 計畫 → 寫入內容。
 * @param {object} p
 * @param {{rows:object[], deps:{pred:string,succ:string,lag:number}[]}} p.plan  planTemplate 的結果
 * @param {string} p.projectId
 * @param {Map<string,string>} p.ids  計畫列的 key → uuid（每次開啟視窗產生一次；重試沿用，避免重複寫入）
 * @param {object[]} p.existing  專案現有項目（normalizeTask 後），用來決定階段的 sort_order 起點
 * @returns {{ mode:'empty'|'append', rows:object[], deps:object[], stageCount:number, itemCount:number }}
 */
export function buildApplyPayload({ plan, projectId, ids, existing }) {
  const mode = (existing ?? []).length ? 'append' : 'empty';
  const base = nextSortOrder(existing ?? [], null); // 最上層：無項目 10、有項目 = 最大 + 10
  const rows = plan.rows.map((r) => {
    const id = ids.get(r.key);
    if (!id) throw new Error(`缺少項目 ${r.key} 的 id`);
    const parentId = r.parentKey ? ids.get(r.parentKey) : null;
    if (r.parentKey && !parentId) throw new Error(`缺少階段 ${r.parentKey} 的 id`);
    const sortOrder = r.parentKey ? r.sortOrder * 10 : base + (r.sortOrder - 1) * 10;
    const db = buildDbRow({ ...r, parentId: parentId ?? '' }, { projectId, sortOrder, id });
    delete db.project_id; // RPC 一律用 p_project_id，不吃列內的值
    delete db.start_constraint;
    delete db.waiting_since; // 範本帶的「等誰」是預設值，不起算卡住天數
    return db;
  });
  // 階段必須排在底下的項目之前（RPC 要求上層先寫入）
  rows.sort((a, b) => Number(!!a.parent_id) - Number(!!b.parent_id));
  const deps = plan.deps.map((d) => {
    const predecessor_id = ids.get(d.pred), successor_id = ids.get(d.succ);
    if (!predecessor_id || !successor_id) throw new Error(`相依 ${d.pred} → ${d.succ} 找不到對應的項目`);
    return { predecessor_id, successor_id, lag_wd: d.lag };
  });
  return {
    mode, rows, deps,
    stageCount: plan.rows.filter((r) => r.kind === 'phase').length,
    itemCount: plan.rows.filter((r) => r.kind !== 'phase').length,
  };
}

/**
 * 呼叫 RPC 一次寫入。成功回傳 { tasks, deps }（資料庫實際寫入的列）；失敗 throw（整批已回滾，資料庫沒有任何殘留）。
 */
export async function applyTemplate(db, projectId, payload) {
  const { data, error } = await db.rpc('schedule_apply_template', {
    p_project_id: projectId, p_rows: payload.rows, p_deps: payload.deps,
  });
  if (error) throw new Error(error.message || '套用範本失敗');
  if (!data || !Array.isArray(data.tasks)) throw new Error('套用範本失敗：伺服器回傳的內容不完整');
  return { tasks: data.tasks, deps: data.deps ?? [] };
}
