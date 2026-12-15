-- ACA 表單規格變體（2026-12-15）：比照 projects.sitechat_variant。
-- 1) projects.aca_variant：文字、預設空字串 = 標準規格；資料庫存代碼（mhr_fb），顯示名稱在 dashboard 的 ACA_VARIANTS。
--    前端上線前必須先有這個欄位，否則 uiToDb 帶 aca_variant 會讓專案儲存失敗；ACA basic settings 表單也會 select 這欄。
alter table public.projects
  add column if not exists aca_variant text default ''::text;

-- 2) aca_variant_values：規格專屬欄位（目前是 MHR F&B 的 checklist 勾選與各 outlet 的 Max guests per table）。
--    一格一列（key 例：chk:buffet:scenarios、max:buffet），存檔只 upsert 有變動的那幾格——
--    五個 outlet 會在不同瀏覽器同時填同一份表單，整包 jsonb 覆寫會讓後存檔的人蓋掉別人剛勾的項目。
--    RLS 比照其他 aca_* 表：anon 憑連結可編輯、staff 全權。
create table if not exists public.aca_variant_values (
  project_id uuid not null,
  key        text not null,
  value      text not null default ''::text,
  updated_at timestamptz not null default now(),
  primary key (project_id, key)
);
alter table public.aca_variant_values enable row level security;
create policy "anon: edit via link" on public.aca_variant_values for all to anon using (true) with check (true);
create policy "staff: full access" on public.aca_variant_values for all to authenticated
  using (auth.email() like '%@aiello.ai') with check (auth.email() like '%@aiello.ai');
