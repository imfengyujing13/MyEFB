-- MyEFB Phase 2: Supabase Cloud Sync Schema
-- Run this SQL in your Supabase project's SQL Editor (100% Free Tier compatible)

create table if not exists public.efb_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  schema_version integer not null default 2,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

-- Automatically update `updated_at` on row insert/update
create or replace function public.handle_efb_snapshots_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_efb_snapshots_updated_at on public.efb_snapshots;
create trigger trg_efb_snapshots_updated_at
  before insert or update on public.efb_snapshots
  for each row
  execute function public.handle_efb_snapshots_updated_at();

-- Enable Row Level Security (RLS)
alter table public.efb_snapshots enable row level security;

-- 4 RLS policies: users can only read/write/delete their own snapshot
drop policy if exists "Users can view own snapshot" on public.efb_snapshots;
create policy "Users can view own snapshot"
  on public.efb_snapshots
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own snapshot" on public.efb_snapshots;
create policy "Users can insert own snapshot"
  on public.efb_snapshots
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own snapshot" on public.efb_snapshots;
create policy "Users can update own snapshot"
  on public.efb_snapshots
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own snapshot" on public.efb_snapshots;
create policy "Users can delete own snapshot"
  on public.efb_snapshots
  for delete
  using (auth.uid() = user_id);

-- Minimal required grants for authenticated users (prevents permission denied on newer Supabase projects)
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.efb_snapshots to authenticated;
