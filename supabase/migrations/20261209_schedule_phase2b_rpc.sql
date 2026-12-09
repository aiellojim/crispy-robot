-- Phase 2b：時程順延的單一交易寫入。
-- 一次更新多列日期；任一列找不到（或不屬於該專案、或沒有權限）就整批回滾。
-- SECURITY INVOKER：沿用 tasks 的 RLS（僅 @aiello.ai 的 authenticated），anon 與 public 不可執行。
-- p_moves 是 JSON 陣列，每個元素：{ id, kind, start, end, duration }
--   kind = 'milestone' → 只寫 deadline = start；其他 → 寫 period_start / period_end / duration_wd。
--   start / end 可為 null（復原時把原本空的日期寫回去）。
create or replace function public.schedule_apply_moves(p_project_id uuid, p_moves jsonb)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  m jsonb;
  n integer := 0;
  cnt integer;
begin
  if p_moves is null or jsonb_typeof(p_moves) <> 'array' then
    raise exception 'p_moves 必須是 JSON 陣列';
  end if;
  if jsonb_array_length(p_moves) > 500 then
    raise exception '一次最多 500 筆';
  end if;
  for m in select * from jsonb_array_elements(p_moves) loop
    if m->>'kind' = 'milestone' then
      update public.tasks
         set deadline = nullif(m->>'start', '')::date, updated_at = now()
       where id = (m->>'id')::uuid and project_id = p_project_id;
    else
      update public.tasks
         set period_start = nullif(m->>'start', '')::date,
             period_end   = nullif(m->>'end', '')::date,
             duration_wd  = nullif(m->>'duration', '')::integer,
             updated_at   = now()
       where id = (m->>'id')::uuid and project_id = p_project_id;
    end if;
    get diagnostics cnt = row_count;
    if cnt <> 1 then
      raise exception '找不到項目 %（或不屬於這個專案、沒有權限）', m->>'id';
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function public.schedule_apply_moves(uuid, jsonb) from public, anon;
grant execute on function public.schedule_apply_moves(uuid, jsonb) to authenticated;
