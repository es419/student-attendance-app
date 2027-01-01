-- Rate limit for failed Telegram /link attempts (stage 9 hardening).
--
-- Idempotent: safe to run more than once. NOT applied to the live project by
-- merging this file -- run it manually (SQL editor or `supabase db push`)
-- and redeploy the attendance-telegram Edge Function. Until it is applied,
-- the bot logs the missing RPCs and linking works without the limit.
--
-- Policy: at most 5 failed attempts per chat in a 15-minute window; the 5th
-- failure blocks the chat for 15 minutes. A successful link clears the row
-- (bot deletes it). Counters are per chat_id, not per code, so guessing
-- against any account's code is throttled.
--
-- Only the Edge Function (service role) touches this table: RLS is enabled
-- with no policies, and table/function access is revoked from anon and
-- authenticated.

create table if not exists public.telegram_link_attempts (
  chat_id text primary key,
  failures integer not null default 0,
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.telegram_link_attempts enable row level security;

revoke all on table public.telegram_link_attempts from anon, authenticated;
grant select, insert, update, delete on table public.telegram_link_attempts to service_role;

-- When (if ever) this chat stops being blocked; null when not blocked.
create or replace function public.telegram_link_blocked_until(p_chat_id text)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select blocked_until
  from public.telegram_link_attempts
  where chat_id = p_chat_id
    and blocked_until > now();
$$;

-- Atomically record one failed attempt and return the block expiry
-- (null when the chat is not blocked after this failure). The upsert is a
-- single statement, so parallel guesses cannot race past the limit.
create or replace function public.telegram_record_link_failure(p_chat_id text)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  result timestamptz;
begin
  insert into public.telegram_link_attempts as attempts
    (chat_id, failures, window_started_at, blocked_until, updated_at)
  values (p_chat_id, 1, now(), null, now())
  on conflict (chat_id) do update set
    failures = case
      when attempts.blocked_until > now() then attempts.failures
      when attempts.window_started_at <= now() - interval '15 minutes' then 1
      else attempts.failures + 1
    end,
    window_started_at = case
      when attempts.blocked_until > now() then attempts.window_started_at
      when attempts.window_started_at <= now() - interval '15 minutes' then now()
      else attempts.window_started_at
    end,
    blocked_until = case
      when attempts.blocked_until > now() then attempts.blocked_until
      when (case
              when attempts.window_started_at <= now() - interval '15 minutes' then 1
              else attempts.failures + 1
            end) >= 5
        then now() + interval '15 minutes'
      else null
    end,
    updated_at = now()
  returning attempts.blocked_until into result;
  return result;
end;
$$;

revoke all on function public.telegram_link_blocked_until(text) from public, anon, authenticated;
revoke all on function public.telegram_record_link_failure(text) from public, anon, authenticated;
grant execute on function public.telegram_link_blocked_until(text) to service_role;
grant execute on function public.telegram_record_link_failure(text) to service_role;
