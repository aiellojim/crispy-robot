-- ACA「驗證來電者」規則表（2026-12-18）：興聯（aca_variant = 'xinglian'）專用分頁的資料。
-- 興聯的 ACA 在特定情境要先連 OpenHub MCP 查顧客資料、驗證來電者身份；這張表記錄「哪些情境、查什麼」。
-- 每列一個情境（scenario）＋要查什麼（query）＋備註（note），三欄都是自由文字：
--   * scenario 不是外鍵，比照 aca_transfer_scenarios.department_name（表單提供現有轉接情境名稱當建議，但不強制）。
--   * 驗證比對哪些欄位、驗證失敗怎麼處理等規格 12/28 討論後才會定，欄位先維持最少，之後加欄位很便宜。
-- 結構比照 aca_faq_documents／aca_transfer_scenarios：id 由前端 uid() 帶入、project_id 無實際 FK、
-- 標準兩條 RLS policy（anon 憑連結可編輯、staff 全權）。
-- projects.aca_variant 是沒有 check constraint 的 text，新代碼 'xinglian' 不需要改欄位，只在 dashboard 的
-- ACA_VARIANTS 加一筆。表單只在 aca_variant = 'xinglian' 時才查這張表，其他專案完全不碰。
-- 前端上線前必須先有這張表。
create table if not exists public.aca_verification_rules (
  id         uuid primary key,
  project_id uuid not null,
  sort_order int  not null default 0,
  scenario   text not null default ''::text,
  query      text not null default ''::text,
  note       text not null default ''::text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists aca_verification_rules_project_idx on public.aca_verification_rules (project_id, sort_order);

alter table public.aca_verification_rules enable row level security;
create policy "anon: edit via link" on public.aca_verification_rules for all to anon using (true) with check (true);
create policy "staff: full access" on public.aca_verification_rules for all to authenticated
  using (auth.email() like '%@aiello.ai') with check (auth.email() like '%@aiello.ai');
