-- 專案時程 Phase 0：additive schema（docs/schedule-roadmap.md）
-- 只新增 nullable／有預設值的欄位與新表；舊讀寫（CalendarPage、TasksTab、App handlers、send-push）不受影響。
-- 還原點：git tag before-schedule-phase0

-- ── 1. tasks 擴充 ──────────────────────────────────────────────
alter table public.tasks
  add column if not exists parent_id uuid references public.tasks(id) on delete set null,
  add column if not exists kind text,                       -- task / milestone / phase；NULL 時依 type 推導（舊程式新增的列不會帶這欄）
  add column if not exists sort_order integer not null default 0,
  add column if not exists pic text,
  add column if not exists progress smallint not null default 0,
  add column if not exists duration_wd integer,             -- 工作日天數；NULL = 由起訖日推算
  add column if not exists start_constraint text not null default 'auto';

alter table public.tasks
  add constraint tasks_kind_check check (kind is null or kind in ('task','milestone','phase')),
  add constraint tasks_progress_check check (progress between 0 and 100),
  add constraint tasks_duration_wd_check check (duration_wd is null or duration_wd >= 0),
  add constraint tasks_start_constraint_check check (start_constraint in ('auto','fixed')),
  add constraint tasks_parent_not_self check (parent_id is null or parent_id <> id);

create index if not exists tasks_project_sort_idx on public.tasks (project_id, sort_order);
create index if not exists tasks_parent_idx on public.tasks (parent_id);

-- 回填舊資料（暫停 updated_at trigger，避免 25 列的 updated_at 全被改成現在）
alter table public.tasks disable trigger trg_tasks_updated_at;
update public.tasks t
   set kind = case t.type when 'deadline' then 'milestone' else 'task' end,
       progress = case when t.completed then 100 else 0 end,
       sort_order = r.rn * 10
  from (select id, row_number() over (partition by project_id order by created_at, id) as rn from public.tasks) r
 where r.id = t.id;
alter table public.tasks enable trigger trg_tasks_updated_at;

-- ── 2. 相依性 ──────────────────────────────────────────────────
create table if not exists public.task_dependencies (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  predecessor_id uuid not null references public.tasks(id) on delete cascade,
  successor_id uuid not null references public.tasks(id) on delete cascade,
  type text not null default 'FS' check (type in ('FS')),   -- 先只有 Finish-to-Start
  lag_wd integer not null default 0,                        -- 工作日；可為負（提前）
  created_at timestamptz not null default now(),
  constraint task_dependencies_no_self check (predecessor_id <> successor_id),
  constraint task_dependencies_unique unique (predecessor_id, successor_id)
);
create index if not exists task_dependencies_project_idx on public.task_dependencies (project_id);
create index if not exists task_dependencies_successor_idx on public.task_dependencies (successor_id);

-- ── 3. 工作日曆 ────────────────────────────────────────────────
-- region 直接用 projects.region 的值（台灣／新加坡／日本…），不另建對照層。
-- kind='holiday'：週一至週五的休息日（含補假）；kind='workday'：週末的補班日。週末本身不存。
create table if not exists public.work_calendars (
  id uuid primary key default gen_random_uuid(),
  region text not null,
  day date not null,
  kind text not null check (kind in ('holiday','workday')),
  name text not null,
  source text not null,
  verified_at date,                                         -- Jim 核對過的日期；NULL = 尚未核對
  created_at timestamptz not null default now(),
  constraint work_calendars_unique unique (region, day)
);

-- 單一專案的自訂休息日／補班日（飯店封館期、美國／澳洲各州假日…）
create table if not exists public.project_non_working_days (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  day date not null,
  kind text not null default 'holiday' check (kind in ('holiday','workday')),
  name text,
  created_at timestamptz not null default now(),
  constraint project_non_working_days_unique unique (project_id, day)
);

-- ── 4. GRANT ＋ RLS（比照 tasks 的「staff: full access」，不開放 anon）──────
alter table public.task_dependencies enable row level security;
alter table public.work_calendars enable row level security;
alter table public.project_non_working_days enable row level security;

grant select, insert, update, delete on public.task_dependencies, public.work_calendars, public.project_non_working_days to authenticated, service_role;
revoke all on public.task_dependencies, public.work_calendars, public.project_non_working_days from anon;

create policy "staff: full access" on public.task_dependencies for all to authenticated
  using ((select auth.email()) like '%@aiello.ai') with check ((select auth.email()) like '%@aiello.ai');
create policy "staff: full access" on public.work_calendars for all to authenticated
  using ((select auth.email()) like '%@aiello.ai') with check ((select auth.email()) like '%@aiello.ai');
create policy "staff: full access" on public.project_non_working_days for all to authenticated
  using ((select auth.email()) like '%@aiello.ai') with check ((select auth.email()) like '%@aiello.ai');
