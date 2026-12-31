-- Core tables schema: kv_store, push_subscriptions, break_reminders.
--
-- Why this file exists:
-- These three tables were created outside this repo (presumably in the
-- Supabase dashboard). The only migration touching them,
-- 20260929_core_tables_rls.sql, assumes they already exist and only sets RLS.
-- On a fresh Supabase project there was therefore no way to recreate the
-- backend from this repo alone. This migration closes that gap.
--
-- Why the date is 20260928 (before the RLS file):
-- On an empty database, `supabase db push` applies migrations in filename
-- order. 20260929 runs `alter table ... enable row level security` on tables
-- that would not exist yet and would fail. Dating this schema file one day
-- earlier makes a fresh `db push` work end to end:
--   20260918 telegram tables -> 20260928 core tables -> 20260929 core RLS.
-- On the existing live project this file is intentionally a no-op for the
-- tables themselves (create table if not exists). Because its timestamp is
-- earlier than migrations that may already be recorded as applied there,
-- `supabase db push` may refuse it as out of order; if you decide to record
-- it on the live project, review it first and use `supabase db push
-- --include-all`, or run it in the SQL editor and repair the migration
-- history. It has NOT been run against the live project as part of the PR
-- that added it.
--
-- Column shapes are inferred from the code that uses them:
--   app.js                                   (browser, publishable key + RLS)
--   supabase/functions/attendance-telegram/  (service role, bypasses RLS)
-- Assumptions that could not be verified against the live database are
-- listed in supabase/README.md. In particular, if a table already exists
-- with different columns, this file does not alter it.
--
-- Idempotent: safe to run more than once. Existing tables and existing RLS
-- policies are left untouched (see the policy blocks at the bottom).

-- ---------------------------------------------------------------------------
-- kv_store: one JSON document per (user, key).
-- Keys used by the app: 'settings', 'attendance:YYYY-MM', 'payslip:YYYY-MM',
-- 'activeSession', 'capWarningState' (and retired 'reception:*' rows that the
-- app deletes on startup). Writes are upserts with onConflict 'user_id,key',
-- which requires the unique constraint below.
-- ---------------------------------------------------------------------------
create table if not exists public.kv_store (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  "key" text not null,
  value jsonb,
  updated_at timestamptz not null default now(),
  constraint kv_store_user_id_key_unique unique (user_id, "key")
);

-- ---------------------------------------------------------------------------
-- push_subscriptions: Web Push endpoints per user/device.
-- app.js upserts { user_id, endpoint, p256dh, auth } with
-- onConflict 'user_id,endpoint' (the keys of PushSubscription.toJSON()),
-- and deletes by (user_id, endpoint) on unsubscribe.
-- ---------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  constraint push_subscriptions_user_id_endpoint_unique unique (user_id, endpoint)
);

-- ---------------------------------------------------------------------------
-- break_reminders: scheduled push notifications.
-- app.js and the Telegram function insert { user_id, fire_at, message } and
-- read back `id` (stored as reminderId inside the activeSession JSON, typed
-- as string in the Edge Function, hence uuid). Cancellation deletes by id
-- where sent = false, so `sent` must default to false: inserts never set it.
-- Whatever sends due reminders (not in this repo - see supabase/README.md)
-- is expected to flip sent to true after delivery.
-- ---------------------------------------------------------------------------
create table if not exists public.break_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  fire_at timestamptz not null,
  message text not null,
  sent boolean not null default false,
  created_at timestamptz not null default now()
);

-- Polling index for the (external) reminder sender: due, unsent rows.
create index if not exists break_reminders_due_idx
  on public.break_reminders (fire_at)
  where sent = false;

create index if not exists break_reminders_user_id_idx
  on public.break_reminders (user_id);

-- ---------------------------------------------------------------------------
-- Row Level Security.
-- The browser app connects with the publishable key, so RLS is the only
-- thing separating one user's data from another's. Policies are created
-- only when a table has no policy at all: the live project already has
-- equivalent "users manage own rows" policies (auth.uid() = user_id), and
-- this migration must not replace or duplicate them. On a fresh project the
-- policies below are created here, and 20260929_core_tables_rls.sql then
-- re-asserts the same rules under the same names.
-- Note: if a table exists with a *wrong* policy, this file will not fix it;
-- verify policies in the dashboard (see supabase/README.md).
-- ---------------------------------------------------------------------------
alter table public.kv_store enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.break_reminders enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'kv_store'
  ) then
    create policy "kv_store_own_rows" on public.kv_store
      for all to authenticated
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'push_subscriptions'
  ) then
    create policy "push_subscriptions_own_rows" on public.push_subscriptions
      for all to authenticated
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'break_reminders'
  ) then
    create policy "break_reminders_own_rows" on public.break_reminders
      for all to authenticated
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;
end $$;

-- Table privileges for the Data API roles. RLS above decides which rows an
-- authenticated user may touch; without these grants PostgREST cannot touch
-- the tables at all on a freshly created project. No grants for anon: the
-- app only accesses these tables after sign-in. The service role (Edge
-- Functions, reminder sender) bypasses RLS.
grant select, insert, update, delete on public.kv_store to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.break_reminders to authenticated;

grant all on public.kv_store to service_role;
grant all on public.push_subscriptions to service_role;
grant all on public.break_reminders to service_role;
