-- row_history：projects / project_progress 的每次 UPDATE／DELETE 都把「改之前的整列」存一份。
-- 起因（2026-12-10）：專案頁停留時用 Cmd+K 換專案，舊專案資料被寫進新專案，而資料庫沒有任何歷史，無法還原。
-- 還原方式：select old_row from row_history where table_name='projects' and row_id='<id>' order by changed_at desc;
-- 只有 staff（@aiello.ai）能讀；沒有任何 client 角色能寫（只有 trigger 以 security definer 寫入）。

create table if not exists public.row_history (
  id           bigint generated always as identity primary key,
  table_name   text        not null,
  row_id       text        not null,
  op           text        not null check (op in ('UPDATE','DELETE')),
  old_row      jsonb       not null,
  changed_cols text[],
  changed_by   uuid,
  changed_email text,
  changed_role text,
  changed_at   timestamptz not null default now()
);
create index if not exists row_history_lookup on public.row_history (table_name, row_id, changed_at desc);

alter table public.row_history enable row level security;
revoke all on public.row_history from anon, authenticated;
grant select on public.row_history to authenticated;
drop policy if exists "staff: read history" on public.row_history;
create policy "staff: read history" on public.row_history for select to authenticated
  using ((select auth.email()) like '%@aiello.ai');

create or replace function public.log_row_history() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := to_jsonb(old) - 'updated_at';
  n jsonb;
  cols text[];
  rid text;
begin
  if tg_op = 'UPDATE' then
    n := to_jsonb(new) - 'updated_at';
    if o = n then return new; end if;          -- 只改 updated_at 的空更新不記
    select array_agg(k order by k) into cols
      from jsonb_object_keys(n) k where n -> k is distinct from o -> k;
  end if;
  rid := case tg_table_name when 'project_progress' then to_jsonb(old) ->> 'project_id' else to_jsonb(old) ->> 'id' end;
  insert into public.row_history (table_name, row_id, op, old_row, changed_cols, changed_by, changed_email, changed_role)
  values (tg_table_name, rid, tg_op, to_jsonb(old), cols, auth.uid(), auth.jwt() ->> 'email', auth.role());
  return case tg_op when 'DELETE' then old else new end;
end $$;
revoke all on function public.log_row_history() from public, anon, authenticated;

drop trigger if exists zz_row_history on public.projects;
create trigger zz_row_history after update or delete on public.projects
  for each row execute function public.log_row_history();
drop trigger if exists zz_row_history on public.project_progress;
create trigger zz_row_history after update or delete on public.project_progress
  for each row execute function public.log_row_history();
