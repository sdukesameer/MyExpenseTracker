-- ============================================================================
--  Auto-capture — one migration, safe to re-run
--
--  Run once in the Supabase SQL editor. Until it has run, the capture
--  function answers 501 and the app keeps auto-capture switched off, so
--  nothing else changes.
--
--  The flow it supports: a phone or a Gmail script forwards each bank alert
--  to netlify/functions/capture.mjs, which reads the amount and payee with
--  plain regular expressions (no AI, so it costs nothing), files it here as
--  a pending row and sends a push notification. The app then asks only for
--  the note and type, and turns the row into a real expense.
--
--  Three tables:
--
--    captured_expenses   the inbox of alerts waiting for a note
--    capture_keys        one secret per person, which is how a forwarder
--                        that cannot sign in says whose inbox it writes to
--    push_subscriptions  the devices to notify
-- ============================================================================


-- ---------------------------------------------------------------------------
--  1. The inbox
--
--  Separate from expenses on purpose. A captured alert is a guess — it may be
--  a self-transfer, a card bill, or something already entered by hand — and
--  it must not reach a total, a budget or an export until somebody has said
--  what it was. status records that answer: 'added' points at the expense it
--  became, 'dismissed' is a no, and the row is kept either way so the same
--  alert arriving again is recognised rather than offered twice.
--
--  fingerprint is how "again" is recognised: the bank's UPI reference when
--  the alert has one (the SMS and the email for one payment share it), and
--  a hash of the text when it does not. Unique per person, so the function
--  can insert with on_conflict and let a duplicate simply do nothing.
-- ---------------------------------------------------------------------------
create table if not exists public.captured_expenses (
    id           bigserial primary key,
    user_id      uuid not null references auth.users(id) on delete cascade,
    amount       numeric(10,2) not null check (amount > 0 and amount <= 1000000),
    txn_date     date not null,
    merchant     text not null default '',
    account      text not null default '',      -- e.g. 'HDFC ••1234', 'ICICI Card ••4321'
    source       text not null default '',      -- 'sms', 'email', 'api', ...
    raw_text     text not null default '',      -- the first 1000 characters, for "what was this?"
    fingerprint  text not null,
    status       text not null default 'pending'
                 check (status in ('pending', 'added', 'dismissed')),
    expense_id   bigint references public.expenses(id) on delete set null,
    note         text,
    type         text,
    created_at   timestamptz not null default now(),
    resolved_at  timestamptz,
    unique (user_id, fingerprint)
);

-- The app's one query: my pending rows, newest transaction first.
create index if not exists idx_captured_expenses_user_status_date
    on public.captured_expenses (user_id, status, txn_date desc);

alter table public.captured_expenses enable row level security;

-- The function writes with the service key, which bypasses this. The browser
-- reads, resolves and dismisses its own rows through it.
drop policy if exists captured_expenses_owner on public.captured_expenses;
create policy captured_expenses_owner on public.captured_expenses
    for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);


-- ---------------------------------------------------------------------------
--  2. Capture keys
--
--  A phone automation or a Google Apps Script cannot sign in, so it carries
--  this key instead, and the function maps it to an account.
--
--  Stored in plain text on purpose. Hashing protects a secret that unlocks
--  something, and this one barely does: all it allows is dropping rows into
--  its owner's own inbox, where they still need the owner's say-so before
--  they count. It cannot read anything back. Only the owner can see it (the
--  policy below), and keeping it readable is what lets the app show it again
--  when the person sets up a second forwarder. Leaked, it is replaced in one
--  tap — replacing the row's key is the whole of revocation.
--
--  The length check stops a hand-typed, guessable key. The default (two
--  random UUIDs, hyphens removed: 64 hex characters, 244 random bits) means
--  the app may insert just { user_id } and read the key back.
-- ---------------------------------------------------------------------------
create table if not exists public.capture_keys (
    user_id       uuid primary key references auth.users(id) on delete cascade,
    key           text not null unique
                  default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
                  check (length(key) >= 32),
    created_at    timestamptz not null default now(),
    last_used_at  timestamptz
);

-- When each forwarder was last heard from, and what came of it:
-- { "sms": { "at": "…", "result": "captured" }, "email": { … } }. Written by
-- the capture function, read by the app's "Is it working?" panel. Added
-- separately so a database from before 1.4 gets it on a re-run.
alter table public.capture_keys
    add column if not exists last_seen jsonb not null default '{}'::jsonb;

alter table public.capture_keys enable row level security;

drop policy if exists capture_keys_owner on public.capture_keys;
create policy capture_keys_owner on public.capture_keys
    for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);


-- ---------------------------------------------------------------------------
--  3. Push subscriptions — one row per device with notifications on
--
--  The keys are the browser's public half of the encryption; the matching
--  private half never leaves the phone.
-- ---------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
    endpoint    text primary key,
    user_id     uuid not null references auth.users(id) on delete cascade,
    p256dh      text not null,
    auth        text not null,
    ua          text not null default '',
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);
create index if not exists idx_push_subs_user on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

-- You can see your own devices and nothing else. Writes go only through
-- save_push_subscription() and remove_push_subscription(); the Netlify
-- function reads every row with the service key, which bypasses RLS.
drop policy if exists push_subscriptions_select on public.push_subscriptions;
create policy push_subscriptions_select on public.push_subscriptions
    for select to authenticated using (user_id = (select auth.uid()));

revoke insert, update, delete on public.push_subscriptions from authenticated, anon;

-- The endpoint is the key. It is an unguessable URL the browser hands out
-- per device, so whoever presents it is on that device — which is why a
-- second person signing in on the same phone simply takes the row over,
-- rather than both of them getting each other's notifications.
create or replace function public.save_push_subscription(
    p_endpoint text, p_p256dh text, p_auth text, p_ua text)
returns void language plpgsql security definer set search_path = public as $$
begin
    if auth.uid() is null then raise exception 'Not signed in'; end if;
    -- Only the browsers' own push services (the same list netlify/lib/webpush.mjs
    -- sends to), so a made-up URL cannot sit in the table at all.
    if p_endpoint is null or length(p_endpoint) > 1000
       or p_endpoint !~* '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)/'
       or coalesce(p_p256dh, '') = '' or length(p_p256dh) > 200
       or coalesce(p_auth, '') = ''   or length(p_auth) > 100 then
        raise exception 'That is not a valid push subscription';
    end if;

    insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, ua)
    values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(coalesce(p_ua, ''), 200))
    on conflict (endpoint) do update
        set user_id = excluded.user_id, p256dh = excluded.p256dh,
            auth = excluded.auth, ua = excluded.ua, updated_at = now();

    -- A browser that keeps rotating its subscription without the old one ever
    -- being reported gone would otherwise grow this without bound.
    delete from public.push_subscriptions
    where user_id = auth.uid()
      and endpoint not in (select endpoint from public.push_subscriptions
                           where user_id = auth.uid()
                           order by updated_at desc limit 10);
end $$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public as $$
    delete from public.push_subscriptions
    where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- Both refuse a caller with no session anyway, but there is no reason to
-- leave them callable by the anonymous role at all.
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
revoke all on function public.remove_push_subscription(text)                 from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text)                 to authenticated;
