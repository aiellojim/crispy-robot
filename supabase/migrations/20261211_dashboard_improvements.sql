-- Hotel Dashboard 改進（2026-12-11，Jim 與 Machu 討論後定案）
--   1. tasks 加「等誰」：waiting_on（飯店／客戶／RD／廠商／內部）＋ waiting_since（改成現在這個對象的那天）
--   2. schedule_baselines：套用範本時自動存一份啟動基準線（含範本 id／版本），之後手動重存必須寫理由
--   3. digest_runs：每日 email digest 每位 PIC 每天寄了什麼，用來比對「有新變化才寄」
--   4. project_health_daily：每天每個專案的紅黃綠，用來抓「今天轉紅」
--   5. schedule_apply_template 多寫 waiting_on（範本 owner 對應來的預設值）
-- 新表都依 2026-10-30 起的規定明確 GRANT + RLS；anon 一律沒有權限。
-- 尚未套用到正式環境：由 Jim 檢查後自己套用。pg_cron 排程在 20261211b（要先建 vault secret）。

-- ── 1. 等誰 ─────────────────────────────────────────────
alter table public.tasks
  add column if not exists waiting_on text,
  add column if not exists waiting_since date;
alter table public.tasks drop constraint if exists tasks_waiting_on_check;
alter table public.tasks add constraint tasks_waiting_on_check
  check (waiting_on is null or waiting_on in ('hotel','client','rd','vendor','internal'));

-- ── 2. 基準線 ───────────────────────────────────────────
create table if not exists public.schedule_baselines (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references public.projects(id) on delete cascade,
  kind             text not null check (kind in ('auto','manual')),
  reason           text,
  template_id      text,
  template_version integer,
  go_live          date,
  tasks            jsonb not null,
  created_at       timestamptz not null default now(),
  created_by       text default (auth.email()),
  constraint schedule_baselines_reason_required check (kind = 'auto' or length(btrim(coalesce(reason,''))) > 0),
  constraint schedule_baselines_tasks_array check (jsonb_typeof(tasks) = 'array')
);
create index if not exists schedule_baselines_project_idx on public.schedule_baselines (project_id, created_at desc);

-- ── 3. digest 寄送紀錄 ─────────────────────────────────
create table if not exists public.digest_runs (
  pic        text not null,
  day        date not null,
  items      jsonb not null default '[]'::jsonb,
  sent       boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (pic, day)
);

-- ── 4. 每日健康度 ──────────────────────────────────────
create table if not exists public.project_health_daily (
  project_id uuid not null references public.projects(id) on delete cascade,
  day        date not null,
  level      text not null check (level in ('green','yellow','red')),
  reasons    jsonb not null default '[]'::jsonb,
  primary key (project_id, day)
);

alter table public.schedule_baselines   enable row level security;
alter table public.digest_runs          enable row level security;
alter table public.project_health_daily enable row level security;
revoke all on public.schedule_baselines, public.digest_runs, public.project_health_daily from anon;

-- 基準線：staff 可讀、可新增；不給改、不給刪（基準線是紀錄）
grant select, insert on public.schedule_baselines to authenticated;
grant all on public.schedule_baselines to service_role;
drop policy if exists "staff: read" on public.schedule_baselines;
create policy "staff: read" on public.schedule_baselines for select to authenticated
  using ((select auth.email()) like '%@aiello.ai');
drop policy if exists "staff: insert" on public.schedule_baselines;
create policy "staff: insert" on public.schedule_baselines for insert to authenticated
  with check ((select auth.email()) like '%@aiello.ai');

-- digest 與每日健康度只由 Edge Function（service_role）寫；staff 只能讀
grant select on public.digest_runs, public.project_health_daily to authenticated;
grant all on public.digest_runs, public.project_health_daily to service_role;
drop policy if exists "staff: read" on public.digest_runs;
create policy "staff: read" on public.digest_runs for select to authenticated
  using ((select auth.email()) like '%@aiello.ai');
drop policy if exists "staff: read" on public.project_health_daily;
create policy "staff: read" on public.project_health_daily for select to authenticated
  using ((select auth.email()) like '%@aiello.ai');

-- ── 5. 套用範本時一併寫入 waiting_on ───────────────────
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
  v_wait text;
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
    v_wait := nullif(r->>'waiting_on', '');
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
      kind, parent_id, sort_order, pic, progress, duration_wd, start_constraint, waiting_on
    ) values (
      v_id, p_project_id, btrim(r->>'name'), coalesce(r->>'description', ''), v_type,
      nullif(r->>'deadline', '')::date, nullif(r->>'period_start', '')::date, nullif(r->>'period_end', '')::date,
      coalesce(r->>'url', ''), coalesce((r->>'is_internal')::boolean, true), coalesce((r->>'completed')::boolean, false),
      v_kind, v_parent, coalesce((r->>'sort_order')::integer, 0), nullif(btrim(coalesce(r->>'pic', '')), ''),
      coalesce((r->>'progress')::integer, 0), nullif(r->>'duration_wd', '')::integer, 'auto', v_wait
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
