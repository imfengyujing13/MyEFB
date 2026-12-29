-- ============================================================================
-- MyEFB Optional Live Telemetry Table (P20 — MSFS SimConnect Light Bridge)
-- ============================================================================
-- 重要说明：
-- 1. 本脚本为【纯可选】扩展。不运行本 SQL 绝不影响 MyEFB 现有全部离线、云端同步与回放功能。
-- 2. 每位用户仅保留 1 行最新覆盖态快照（< 1 KB/人），严格遵守 Supabase 免费档额度。
-- 3. 强制开启 RLS：仅允许已登录用户本人（auth.uid() = user_id）读写，严禁使用 service_role。
-- ============================================================================

create table if not exists public.sim_telemetry (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.sim_telemetry enable row level security;

drop policy if exists "Users can read own telemetry" on public.sim_telemetry;
create policy "Users can read own telemetry"
  on public.sim_telemetry
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own telemetry" on public.sim_telemetry;
create policy "Users can insert own telemetry"
  on public.sim_telemetry
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own telemetry" on public.sim_telemetry;
create policy "Users can update own telemetry"
  on public.sim_telemetry
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own telemetry" on public.sim_telemetry;
create policy "Users can delete own telemetry"
  on public.sim_telemetry
  for delete
  using (auth.uid() = user_id);
