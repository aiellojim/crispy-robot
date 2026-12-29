-- 時程刪除（單筆與批次）的單一交易寫入：刪項目 ＋ 前後相依重接。任何一步失敗整批回滾。
-- SECURITY INVOKER：沿用 tasks／task_dependencies 的 RLS（僅 @aiello.ai 的 authenticated）；anon 與 public 不可執行。
-- 重接內容由前端 src/schedule/batchDelete.js 算好（使用者看到的預覽就是實際寫入的內容）。
--   p_ids      要刪的項目（最多 500）
--   p_touched  預覽時看到、與這些項目相關的相依 id；和資料庫現況不一致（別人剛改過）就整批拒絕
--   p_add      [{ predecessor_id, successor_id, lag_wd }]
--   p_update   [{ id, lag_wd }]
-- 回傳：{ deps: [新增的相依列] }
-- 只刪階段時，子項目由 tasks_parent_id_fkey 的 on delete set null 移到最上層；相依由外鍵 cascade 刪除。
create or replace function public.schedule_delete_tasks(p_project_id uuid, p_ids uuid[], p_touched uuid[], p_add jsonb, p_update jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  d jsonb;
  cnt integer;
  v_id uuid;
  v_pred uuid;
  v_succ uuid;
  added uuid[] := '{}';
begin
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception '沒有要刪除的項目'; end if;
  if cardinality(p_ids) > 500 then raise exception '一次最多 500 個項目'; end if;

  if exists (
    select 1 from public.task_dependencies x
     where (x.predecessor_id = any(p_ids) or x.successor_id = any(p_ids)) and not (x.id = any(coalesce(p_touched, '{}')))
  ) or (
    select count(*) from public.task_dependencies x
     where x.id = any(coalesce(p_touched, '{}')) and (x.predecessor_id = any(p_ids) or x.successor_id = any(p_ids))
  ) <> coalesce(cardinality(p_touched), 0) then
    raise exception '相依資料已經有變動，請重新整理頁面後再刪除';
  end if;

  delete from public.tasks where id = any(p_ids) and project_id = p_project_id;
  get diagnostics cnt = row_count;
  if cnt <> cardinality(p_ids) then
    raise exception '有項目找不到（或不屬於這個專案、沒有權限），請重新整理頁面';
  end if;

  for d in select * from jsonb_array_elements(coalesce(p_update, '[]'::jsonb)) loop
    update public.task_dependencies set lag_wd = (d->>'lag_wd')::integer
     where id = (d->>'id')::uuid and project_id = p_project_id;
    get diagnostics cnt = row_count;
    if cnt <> 1 then raise exception '要更新的相依不存在，請重新整理頁面'; end if;
  end loop;

  for d in select * from jsonb_array_elements(coalesce(p_add, '[]'::jsonb)) loop
    v_pred := (d->>'predecessor_id')::uuid;
    v_succ := (d->>'successor_id')::uuid;
    if (select count(*) from public.tasks t where t.id in (v_pred, v_succ) and t.project_id = p_project_id) <> 2 then
      raise exception '重接的兩端必須是這個專案裡保留的項目';
    end if;
    insert into public.task_dependencies (project_id, predecessor_id, successor_id, type, lag_wd)
    values (p_project_id, v_pred, v_succ, 'FS', (d->>'lag_wd')::integer)
    returning id into v_id;
    added := added || v_id;
  end loop;

  return jsonb_build_object('deps', coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'predecessor_id', x.predecessor_id, 'successor_id', x.successor_id, 'type', x.type, 'lag_wd', x.lag_wd))
      from public.task_dependencies x where x.id = any(added)
  ), '[]'::jsonb));
end;
$$;

revoke all on function public.schedule_delete_tasks(uuid, uuid[], uuid[], jsonb, jsonb) from public, anon;
grant execute on function public.schedule_delete_tasks(uuid, uuid[], uuid[], jsonb, jsonb) to authenticated;
