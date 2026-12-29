// 刪除寫入：planDelete 的結果 → 單一交易 RPC schedule_delete_tasks。失敗 throw，資料庫沒有任何變動。
export async function applyDelete(db, projectId, plan) {
  const { data, error } = await db.rpc('schedule_delete_tasks', {
    p_project_id: projectId,
    p_ids: plan.ids,
    p_touched: plan.touched,
    p_add: plan.add.map((a) => ({ predecessor_id: a.pred, successor_id: a.succ, lag_wd: a.lag })),
    p_update: plan.update.map((u) => ({ id: u.id, lag_wd: u.lag })),
  });
  if (error) throw new Error(error.message || '刪除失敗');
  return { deps: data?.deps ?? [] };
}
