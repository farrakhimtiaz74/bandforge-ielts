-- ============================================================================
-- BandForge IELTS: Supabase schema, RLS policies and auth trigger
-- Run once in: Supabase Dashboard > SQL Editor > New query > Run
-- Safe to re-run: uses IF NOT EXISTS / DROP POLICY IF EXISTS.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  display_name      text not null default '' check (char_length(display_name) <= 80),
  target_country    text not null default '' check (char_length(target_country) <= 60),
  target_university text not null default '' check (char_length(target_university) <= 120),
  exam_date         date,
  target_overall    numeric(2,1) not null default 7.0 check (target_overall between 0 and 9),
  target_writing    numeric(2,1) not null default 7.0 check (target_writing between 0 and 9),
  target_speaking   numeric(2,1) not null default 7.0 check (target_speaking between 0 and 9),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table if not exists public.submissions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  module      text not null check (module in ('writing', 'speaking')),
  task        text not null check (task in ('task1', 'task2', 'part1', 'part2', 'part3')),
  prompt      text not null check (char_length(prompt) <= 4000),
  response    text not null check (char_length(response) <= 20000),
  overall     numeric(2,1) not null check (overall between 0 and 9),
  scores      jsonb not null default '{}'::jsonb,
  evaluation  jsonb not null default '{}'::jsonb,
  word_count  integer not null default 0 check (word_count >= 0),
  created_at  timestamptz not null default now()
);

create table if not exists public.mistake_bank (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category        text not null check (category in ('grammar', 'vocabulary', 'coherence', 'speaking')),
  original        text not null check (char_length(original) <= 2000),
  correction      text not null check (char_length(correction) <= 2000),
  explanation     text not null default '' check (char_length(explanation) <= 1000),
  mastery         smallint not null default 0 check (mastery between 0 and 3),
  times_seen      integer not null default 1 check (times_seen >= 1),
  last_drilled_at timestamptz,
  created_at      timestamptz not null default now()
);

create index if not exists submissions_user_created_idx on public.submissions (user_id, created_at desc);
create index if not exists submissions_user_module_idx  on public.submissions (user_id, module);
create index if not exists mistake_bank_user_mastery_idx on public.mistake_bank (user_id, mastery);

-- ---------------------------------------------------------------------------
-- 2. Keep profiles.updated_at current
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Auto-create an empty profile for every new auth user
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 4. Row-Level Security: every table, every command, owner only
-- ---------------------------------------------------------------------------

alter table public.profiles      enable row level security;
alter table public.submissions   enable row level security;
alter table public.mistake_bank  enable row level security;

-- Revoke anonymous access entirely; only signed-in users may touch these tables.
revoke all on public.profiles, public.submissions, public.mistake_bank from anon;
grant select, insert, update, delete on public.profiles, public.submissions, public.mistake_bank to authenticated;

-- profiles: the row id IS the auth user id
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated using (auth.uid() = id);

-- submissions
drop policy if exists "submissions_select_own" on public.submissions;
create policy "submissions_select_own" on public.submissions
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "submissions_insert_own" on public.submissions;
create policy "submissions_insert_own" on public.submissions
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "submissions_update_own" on public.submissions;
create policy "submissions_update_own" on public.submissions
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "submissions_delete_own" on public.submissions;
create policy "submissions_delete_own" on public.submissions
  for delete to authenticated using (auth.uid() = user_id);

-- mistake_bank
drop policy if exists "mistake_bank_select_own" on public.mistake_bank;
create policy "mistake_bank_select_own" on public.mistake_bank
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "mistake_bank_insert_own" on public.mistake_bank;
create policy "mistake_bank_insert_own" on public.mistake_bank
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "mistake_bank_update_own" on public.mistake_bank;
create policy "mistake_bank_update_own" on public.mistake_bank
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "mistake_bank_delete_own" on public.mistake_bank;
create policy "mistake_bank_delete_own" on public.mistake_bank
  for delete to authenticated using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 5. Verification (optional): every table should show rowsecurity = true
-- ---------------------------------------------------------------------------
-- select tablename, rowsecurity from pg_tables
-- where schemaname = 'public' and tablename in ('profiles','submissions','mistake_bank');
