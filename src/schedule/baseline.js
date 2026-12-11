// 時程基準線（2026-12-11）：套用範本時自動存一份「啟動基準線」，之後要重存必須寫理由。
// 基準線只新增、不修改，存在 schedule_baselines；之後的「實際 vs 計畫」比較從這裡讀。
import { normalizeTask } from './tree.js';

/** 目前的時程項目 → 基準線要存的精簡快照（只留比較需要的欄位）。 */
export function snapshotTasks(tasks) {
  return (tasks ?? []).map((t) => {
    const n = normalizeTask(t);
    return { id: n.id, name: n.name, kind: n.kind, start: n.start, end: n.end, parent_id: n.parentId, completed: !!t.completed };
  });
}

/** 範本清單 → 要記在基準線上的 id／版本（多份範本時 id 用「+」串起來、版本取最大）。 */
export function templateStamp(templates) {
  const list = (templates ?? []).filter((t) => t && t.id);
  if (!list.length) return { template_id: null, template_version: null };
  return {
    template_id: list.map((t) => t.id).join('+'),
    template_version: Math.max(...list.map((t) => Number(t.version) || 0)) || null,
  };
}

/** 寫入一筆基準線；kind='manual' 時 reason 必填（資料庫也有同樣的檢查）。回傳寫入的列。 */
export async function saveBaseline(db, { projectId, kind, reason = '', templates = [], goLive = '', tasks }) {
  if (kind === 'manual' && !reason.trim()) throw new Error('重存基準線要寫理由');
  const row = {
    project_id: projectId, kind, reason: reason.trim() || null,
    ...templateStamp(templates), go_live: goLive || null, tasks: snapshotTasks(tasks),
  };
  const { data, error } = await db.from('schedule_baselines').insert(row).select('id,kind,reason,template_id,template_version,go_live,created_at,created_by').single();
  if (error) throw new Error(error.message || '基準線儲存失敗');
  return data;
}

/** 讀這個專案最新的基準線與套用過的範本版本。表還沒建（migration 未套用）時回傳 status:'unavailable'，畫面就不顯示。 */
export async function loadBaselineInfo(db, projectId) {
  const { data, error } = await db.from('schedule_baselines')
    .select('id,kind,reason,template_id,template_version,go_live,created_at,created_by')
    .eq('project_id', projectId).order('created_at', { ascending: false }).limit(20);
  if (error) return { status: 'unavailable', latest: null, template: null, count: 0 };
  const rows = data ?? [];
  return {
    status: 'ready', latest: rows[0] ?? null, count: rows.length,
    template: rows.find((r) => r.template_id) ?? null,
  };
}
