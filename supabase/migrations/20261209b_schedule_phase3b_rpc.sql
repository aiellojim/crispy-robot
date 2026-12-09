-- Phase 3b：套用標準範本的單一交易寫入。
-- 一次寫入多個時程項目（tasks）與相依（task_dependencies）；任何一步失敗整批回滾，資料庫不會留下半套範本。
-- SECURITY INVOKER：沿用 tasks／task_dependencies 的 RLS（僅 @aiello.ai 的 authenticated）；anon 與 public 不可執行。
--
-- p_rows：JSON 陣列，每個元素是一列 tasks（欄位名稱同資料表）：
--   { id, parent_id, name, description, type, deadline, period_start, period_end, url, is_internal, completed,
--     kind, sort_order, pic, progress, duration_wd }
--   - id 由呼叫端產生（uuid），這樣畫面不用重新查詢就能對上相依；project_id 一律用 p_project_id，不吃 JSON 內的值。
--   - 階段（parent）必須排在它的子項目之前；parent_id 只能指向同一次呼叫裡先寫入的列。
-- p_deps：JSON 陣列，每個元素 { predecessor_id, successor_id, lag_wd }，兩端都必須是這次寫入的項目；type 固定 FS。
-- 回傳：{ tasks: [寫入後的列], deps: [{ id, predecessor_id, successor_id, type, lag_wd }] }
create or replace function public.schedule_apply_template(p_project_id uuid, p_rows jsonb, p_deps jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  r jsonb;
  d jsonb;
  ids uuid[] := '{}';
  dep_ids uuid[] := '{}';
  v_id uuid;
  v_parent uuid;
  v_kind text;
  v_type text;
  v_dep uuid;
  v_pred uuid;
  v_succ uuid;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'p_rows 必須是非空的 JSON 陣列';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception '一次最多 500 個項目';
  end if;
  if p_deps is null then p_deps := '[]'::jsonb; end if;
  if jsonb_typeof(p_deps) <> 'array' then
    raise exception 'p_deps 必須是 JSON 陣列';
  end if;
  if jsonb_array_length(p_deps) > 2000 then
    raise exception '一次最多 2000 條相依';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id) then
    raise exception '找不到專案 %（或沒有權限）', p_project_id;
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_id := (r->>'id')::uuid;
    v_kind := r->>'kind';
    v_type := r->>'type';
    if v_id is null then raise exception '每個項目都需要 id'; end if;
    if v_id = any(ids) then raise exception '項目 id 重複：%', v_id; end if;
    if v_kind is null or v_kind not in ('task', 'milestone', 'phase') then
      raise exception '項目 % 的 kind 不合法：%', v_id, v_kind;
    end if;
    if v_type is null or v_type not in ('deadline', 'period') then
      raise exception '項目 % 的 type 不合法：%', v_id, v_type;
    end if;
    if btrim(coalesce(r->>'name', '')) = '' then
      raise exception '項目 % 沒有名稱', v_id;
    end if;
    v_parent := nullif(r->>'parent_id', '')::uuid;
    if v_parent is not null and not (v_parent = any(ids)) then
      raise exception '項目 % 的上層必須是同一次寫入、且排在它前面的項目', v_id;
    end if;
    insert into public.tasks (
      id, project_id, name, description, type, deadline, period_start, period_end, url, is_internal, completed,
      kind, parent_id, sort_order, pic, progress, duration_wd, start_constraint
    ) values (
      v_id, p_project_id, btrim(r->>'name'), coalesce(r->>'description', ''), v_type,
      nullif(r->>'deadline', '')::date, nullif(r->>'period_start', '')::date, nullif(r->>'period_end', '')::date,
      coalesce(r->>'url', ''), coalesce((r->>'is_internal')::boolean, true), coalesce((r->>'completed')::boolean, false),
      v_kind, v_parent, coalesce((r->>'sort_order')::integer, 0), nullif(btrim(coalesce(r->>'pic', '')), ''),
      coalesce((r->>'progress')::integer, 0), nullif(r->>'duration_wd', '')::integer, 'auto'
    );
    ids := ids || v_id;
  end loop;

  for d in select * from jsonb_array_elements(p_deps) loop
    v_pred := (d->>'predecessor_id')::uuid;
    v_succ := (d->>'successor_id')::uuid;
    if not (v_pred = any(ids)) or not (v_succ = any(ids)) then
      raise exception '相依的兩端都必須是這次寫入的項目（% → %）', v_pred, v_succ;
    end if;
    insert into public.task_dependencies (project_id, predecessor_id, successor_id, type, lag_wd)
    values (p_project_id, v_pred, v_succ, 'FS', coalesce((d->>'lag_wd')::integer, 0))
    returning id into v_dep;
    dep_ids := dep_ids || v_dep;
  end loop;

  return jsonb_build_object(
    'tasks', coalesce((select jsonb_agg(to_jsonb(t) order by t.sort_order) from public.tasks t where t.id = any(ids)), '[]'::jsonb),
    'deps', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'predecessor_id', x.predecessor_id, 'successor_id', x.successor_id, 'type', x.type, 'lag_wd', x.lag_wd))
        from public.task_dependencies x where x.id = any(dep_ids)
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.schedule_apply_template(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.schedule_apply_template(uuid, jsonb, jsonb) to authenticated;
