-- ---------------------------------------------------------------------------
--  Scheduled notifications: daily reminder, budget alerts, recurring due,
--  weekly summary (netlify/functions/reminders.mjs).
--
--  Safe to re-run. Apply with ./scripts/db apply notify, or paste into the
--  Supabase SQL editor. Needs supabase/capture.sql first (push_subscriptions).
--
--  What each person wants is in user_profiles.settings.notify, written by the
--  app (Settings → Notifications). The function runs hourly with the service
--  key and only acts on the people whose chosen hour (IST) it is.
-- ---------------------------------------------------------------------------

-- 1. Per-user settings, synced between devices. The app works without this
--    column, but the server cannot read preferences that only live on a phone.
alter table public.user_profiles
    add column if not exists settings jsonb not null default '{}'::jsonb;

-- Once supabase/admin.sql has run, the browser may write only named columns
-- of its own profile row; settings must be one of them. Harmless otherwise.
grant insert (settings), update (settings) on public.user_profiles to authenticated;

-- 2. What has been sent, so an hourly job never sends the same thing twice.
--    period is the day (daily, recurring, weekly) or the month and level
--    (budget: '2026-12:total:90').
create table if not exists public.notification_log (
    user_id  uuid not null references auth.users(id) on delete cascade,
    kind     text not null check (kind in ('daily', 'budget', 'recurring', 'weekly')),
    period   text not null check (length(period) <= 64),
    sent_at  timestamptz not null default now(),
    primary key (user_id, kind, period)
);

-- Service role only: RLS on with no policies, and no table privileges for the
-- browser's roles. Nobody signed in can read or forge the log.
alter table public.notification_log enable row level security;
revoke all on public.notification_log from anon, authenticated;
grant all on public.notification_log to service_role;

create index if not exists idx_notification_log_sent on public.notification_log (sent_at);
