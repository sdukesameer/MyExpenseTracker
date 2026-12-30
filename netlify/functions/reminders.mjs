// ---------------------------------------------------------------------------
//  Scheduled notifications: the daily nudge, payments waiting to be filed,
//  budget alerts, recurring expenses falling due, and a Sunday summary
//
//  Runs every hour at :05 (netlify.toml and the config below). Each person
//  picks an hour in Settings → Notifications (India time, settings.notify.hour);
//  this only acts on the people whose hour it is, so each gets at most one
//  check a day. What to send is decided by decide(), a pure function the
//  tests drive directly. What has been sent is written to notification_log
//  BEFORE sending (insert, ignore duplicates), so a retried or overlapping
//  run can never send the same thing twice — at most once, by design.
//
//  Reads with the service key, straight through PostgREST, like capture.mjs.
//  Needs supabase/capture.sql (push_subscriptions) and supabase/notify.sql
//  (the settings column and notification_log), plus the VAPID keys. Anything
//  missing and the run does nothing and says why in the function log.
//
//  Scheduled functions cannot be called over HTTP on Netlify in production.
//  As a second guard, anything that does not look like Netlify's scheduler
//  (a POST whose JSON body carries next_run) is answered without work.
// ---------------------------------------------------------------------------

import { vapidFromEnv, pushToUser } from '../lib/webpush.mjs';

export const config = { schedule: '5 * * * *' };

const TIME_BUDGET_MS = 20000;   // the run's own deadline, well under the 30s limit
const MAX_USERS = 400;          // bounded work per run (logged when hit)
const PAGE = 200;               // profiles read per request
const DEFAULT_RULES = [
  { scope: 'total', percent: 90 },
  { scope: 'total', percent: 100 },
  { scope: 'billed', percent: 100 },
  { scope: 'unbilled', percent: 100 },
];
const DEFAULT_NOTIFY = { daily: false, pending: true, hour: 21, budget: true, recurring: true, weekly: false };

/* ============================ pure helpers ================================ */

const pad2 = (n) => String(n).padStart(2, '0');

/** The calendar date, hour and weekday in India for an instant. */
export function istParts(now) {
  const t = new Date(now + 5.5 * 3600 * 1000);
  return {
    date: t.toISOString().slice(0, 10),
    year: t.getUTCFullYear(),
    month: t.getUTCMonth() + 1,
    day: t.getUTCDate(),
    hour: t.getUTCHours(),
    weekday: t.getUTCDay(),
  };
}

export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function rupees(n) {
  const v = Math.round(Number(n) || 0);
  try {
    return '₹' + v.toLocaleString('en-IN');
  } catch {
    return '₹' + v;
  }
}

/** settings.notify with defaults, defensively: the column is written by browsers. */
export function readNotify(settings) {
  const raw = settings && typeof settings === 'object' && settings.notify && typeof settings.notify === 'object' ? settings.notify : {};
  const hour = Number.isInteger(raw.hour) && raw.hour >= 0 && raw.hour <= 23 ? raw.hour : DEFAULT_NOTIFY.hour;
  return {
    daily: raw.daily === true,
    pending: raw.pending !== false,
    hour,
    budget: raw.budget !== false,
    recurring: raw.recurring !== false,
    weekly: raw.weekly === true,
  };
}

function readRules(settings) {
  const list = Array.isArray(settings?.alertRules) ? settings.alertRules : DEFAULT_RULES;
  return list
    .filter((r) => r && ['total', 'billed', 'unbilled'].includes(r.scope) && Number(r.percent) > 0 && Number(r.percent) <= 1000)
    .map((r) => ({ scope: r.scope, percent: Math.round(Number(r.percent)) }))
    .slice(0, 12);
}

/** Does this person want anything at all checked at this hour? */
export function isDue(settings, now) {
  const n = readNotify(settings);
  if (n.hour !== istParts(now).hour) return false;
  return n.daily || n.pending || n.budget || n.recurring || n.weekly;
}

/**
 * What to send one person right now. Pure: no I/O.
 *
 *   now        epoch ms
 *   settings   user_profiles.settings
 *   expenses   [{ amount, date, billed, type }] from the 1st of this month or
 *              13 days ago, whichever is earlier, to today
 *   budget     { monthly_billed_budget, monthly_unbilled_budget } | null
 *   recurring  active recurring_expenses rows
 *   pending    captured_expenses rows still waiting, [{ amount }]
 *
 * Returns [{ kind, period, payload }]. `period` is the dedupe key with kind.
 */
export function decide({ now, settings, expenses = [], budget = null, recurring = [], pending = [] }) {
  const notify = readNotify(settings);
  const t = istParts(now);
  if (notify.hour !== t.hour) return [];
  const out = [];
  const ym = `${t.year}-${pad2(t.month)}`;
  const monthStart = `${ym}-01`;
  const rows = expenses.filter((e) => e && typeof e.date === 'string' && Number(e.amount) > 0);

  // ---- pending: captured payments nobody has filed yet --------------------
  // Logged as 'daily', a kind notification_log already accepts, with its own
  // period. It takes the place of the plain nudge: one push a night says enough.
  const waiting = notify.pending ? pending.filter((p) => p && Number(p.amount) > 0) : [];
  if (waiting.length) {
    out.push({
      kind: 'daily',
      period: `${t.date}:pending`,
      payload: {
        title: `${waiting.length} payment${waiting.length === 1 ? '' : 's'} waiting, ${rupees(waiting.reduce((s, p) => s + Number(p.amount), 0))}`,
        body: 'They count in no total until you add or dismiss them. Tap to sort them.',
        url: '/',
        tag: 'pending-payments',
        // Last night's may still be unread: replace it, but do make a sound.
        renotify: true,
      },
    });
  }

  // ---- daily: nothing logged today ---------------------------------------
  if (notify.daily && !waiting.length && !rows.some((e) => e.date === t.date)) {
    out.push({
      kind: 'daily',
      period: t.date,
      payload: { title: 'Nothing logged today', body: 'Spent anything? It takes two taps — tap to add it.', url: '/?add=1', tag: 'daily-reminder' },
    });
  }

  // ---- budget: the highest alert level crossed, per scope -----------------
  if (notify.budget && budget) {
    const billedBudget = Number(budget.monthly_billed_budget) || 0;
    const unbilledBudget = Number(budget.monthly_unbilled_budget) || 0;
    const tracking = settings?.trackBilling !== false;
    let billed = 0;
    let unbilled = 0;
    for (const e of rows) {
      if (e.date < monthStart || e.date > t.date) continue;
      if (e.billed) billed += Number(e.amount);
      else unbilled += Number(e.amount);
    }
    const scopes = {
      total: { spent: billed + unbilled, budget: billedBudget + unbilledBudget, label: '' },
      billed: { spent: billed, budget: billedBudget, label: 'billed ' },
      unbilled: { spent: unbilled, budget: unbilledBudget, label: 'unbilled ' },
    };
    const monthName = new Date(Date.UTC(t.year, t.month - 1, 1)).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' });
    for (const scope of tracking ? ['total', 'billed', 'unbilled'] : ['total']) {
      const s = scopes[scope];
      if (!(s.budget > 0)) continue;
      // With only one of the two budgets set, that scope IS the total: one push, not two.
      if (scope !== 'total' && s.budget === scopes.total.budget) continue;
      const used = (s.spent / s.budget) * 100;
      const crossed = readRules(settings).filter((r) => r.scope === scope && used >= r.percent).sort((a, b) => b.percent - a.percent)[0];
      if (!crossed) continue;
      const left = s.budget - s.spent;
      out.push({
        kind: 'budget',
        period: `${ym}:${scope}:${crossed.percent}`,
        payload: {
          title: `${Math.round(used)}% of your ${s.label}${monthName} budget used`,
          body: left >= 0
            ? `${rupees(left)} left for the rest of the month.`
            : `Over by ${rupees(-left)}.`,
          url: '/budget',
          tag: `budget-${scope}`,
        },
      });
    }
  }

  // ---- recurring: falling due today, not yet handled this month -----------
  if (notify.recurring) {
    const dim = daysInMonth(t.year, t.month);
    const due = recurring.filter((r) => r && r.active !== false
      && Math.min(Number(r.day_of_month) || 0, dim) === t.day
      && !(Number(r.last_added_year) === t.year && Number(r.last_added_month) === t.month));
    if (due.length) {
      const total = due.reduce((s, r) => s + Number(r.amount || 0), 0);
      out.push({
        kind: 'recurring',
        period: t.date,
        payload: due.length === 1
          ? { title: `${String(due[0].note || due[0].type || 'A recurring expense').slice(0, 60)} is due today`, body: `${rupees(due[0].amount)} — tap to add it or skip it.`, url: '/', tag: 'recurring-due' }
          : { title: `${due.length} recurring expenses due today`, body: `${rupees(total)} in all — tap to add or skip each.`, url: '/', tag: 'recurring-due' },
      });
    }
  }

  // ---- weekly: Sunday, this week against last -----------------------------
  if (notify.weekly && t.weekday === 0) {
    const from = addDays(t.date, -6);
    const prevFrom = addDays(t.date, -13);
    const prevTo = addDays(t.date, -7);
    let week = 0;
    let prev = 0;
    const byType = new Map();
    for (const e of rows) {
      if (e.date >= from && e.date <= t.date) {
        week += Number(e.amount);
        byType.set(e.type, (byType.get(e.type) || 0) + Number(e.amount));
      } else if (e.date >= prevFrom && e.date <= prevTo) prev += Number(e.amount);
    }
    const top = [...byType.entries()].sort((a, b) => b[1] - a[1])[0];
    const change = prev > 0 ? Math.round(((week - prev) / prev) * 100) : null;
    out.push({
      kind: 'weekly',
      period: t.date,
      payload: {
        title: `This week: ${rupees(week)}`,
        body: [
          change === null ? null : change === 0 ? 'The same as last week' : `${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than last week`,
          top && top[0] ? `most on ${top[0]}` : null,
        ].filter(Boolean).join(', ') || 'Nothing logged this week.',
        url: '/insights',
        tag: 'weekly-summary',
      },
    });
  }

  return out;
}

/* ================================ I/O ==================================== */

function restClient(env) {
  const base = env.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1';
  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
    'Content-Type': 'application/json',
  };
  const get = async (path) => {
    const res = await fetch(base + path, { headers });
    if (!res.ok) throw new Error(`GET ${path.split('?')[0]} ${res.status}`);
    return res.json();
  };
  return { base, headers, get };
}

const inList = (ids) => '(' + ids.map((id) => encodeURIComponent(id)).join(',') + ')';
const isUuid = (s) => /^[0-9a-f-]{36}$/i.test(String(s));

/** One run. Exported so it can be exercised against a fake fetch. */
export async function run({ env = process.env, now = Date.now(), request = null, log = console.log } = {}) {
  const started = Date.now();
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return { skipped: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set' };
  const vapid = vapidFromEnv(request);
  if (!vapid) return { skipped: 'VAPID keys not set' };
  const db = restClient(env);
  const t = istParts(now);

  // notify.sql must have run, or there is no way to avoid sending twice.
  const probe = await fetch(db.base + '/notification_log?select=kind&limit=1', { headers: db.headers });
  if (!probe.ok) return { skipped: 'notification_log missing — run supabase/notify.sql' };

  // Housekeeping once a day: the log only needs the last few months.
  if (t.hour === 4) {
    const cutoff = new Date(now - 120 * 86400e3).toISOString();
    await fetch(db.base + '/notification_log?sent_at=lt.' + encodeURIComponent(cutoff), {
      method: 'DELETE', headers: { ...db.headers, Prefer: 'return=minimal' },
    }).catch(() => {});
  }

  // Whose hour it is, chosen by the database rather than by cutting a list of
  // subscriptions short: a pile of (possibly fake) push subscriptions must not
  // crowd out the people actually due. Ordered and paged, so nobody is skipped
  // at random; anyone without a device is dropped afterwards.
  let profiles = [];
  const hourFilter = t.hour === DEFAULT_NOTIFY.hour
    ? `or=(settings->notify->>hour.eq.${t.hour},settings->notify->>hour.is.null)`
    : `settings->notify->>hour=eq.${t.hour}`;
  let capped = false;
  for (let offset = 0; ; offset += PAGE) {
    let page;
    try {
      page = await db.get(`/user_profiles?select=user_id,settings&${hourFilter}&order=user_id&limit=${PAGE}&offset=${offset}`);
    } catch (e) {
      return { skipped: 'user_profiles.settings unreadable (' + e.message + ') — run supabase/notify.sql' };
    }
    const due = page.filter((p) => isUuid(p.user_id) && isDue(p.settings, now));
    if (due.length) {
      const withDevice = new Set((await db.get('/push_subscriptions?select=user_id&user_id=in.' + inList(due.map((p) => p.user_id)))).map((s) => s.user_id));
      profiles.push(...due.filter((p) => withDevice.has(p.user_id)));
    }
    if (page.length < PAGE) break;
    if (profiles.length >= MAX_USERS) {
      capped = true;
      break;
    }
  }
  if (profiles.length > MAX_USERS) capped = true;
  profiles = profiles.slice(0, MAX_USERS);
  if (capped) log(`reminders: more than ${MAX_USERS} people are due this hour; the rest were not reached`);
  if (!profiles.length) return { users: 0, sent: 0 };

  const result = { users: profiles.length, sent: 0, skipped: 0, failed: 0, timedOut: false };
  const since = [addDays(t.date, -13), `${t.year}-${pad2(t.month)}-01`].sort()[0];

  for (const p of profiles) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      result.timedOut = true;
      break;
    }
    try {
      const notify = readNotify(p.settings);
      const uid = encodeURIComponent(p.user_id);
      const needExpenses = notify.daily || notify.budget || notify.weekly;
      const [expenses, budgets, recurring, pending] = await Promise.all([
        needExpenses
          ? db.get(`/expenses?select=amount,date,billed,type&user_id=eq.${uid}&date=gte.${since}&date=lte.${t.date}&limit=5000`)
          : [],
        notify.budget
          ? db.get(`/user_budgets?select=monthly_billed_budget,monthly_unbilled_budget&user_id=eq.${uid}&budget_year=eq.${t.year}&budget_month=eq.${t.month}`)
          : [],
        // Optional table: a deployment without recurring expenses just has none.
        notify.recurring
          ? db.get(`/recurring_expenses?select=amount,type,note,day_of_month,active,last_added_year,last_added_month&user_id=eq.${uid}&active=eq.true`).catch(() => [])
          : [],
        // Optional table too: auto-capture may not be set up.
        notify.pending
          ? db.get(`/captured_expenses?select=amount&user_id=eq.${uid}&status=eq.pending&limit=1000`).catch(() => [])
          : [],
      ]);
      const decisions = decide({ now, settings: p.settings, expenses, budget: budgets[0] || null, recurring, pending });

      for (const d of decisions) {
        // Claim it first. An empty answer means an earlier run already did.
        const claim = await fetch(db.base + '/notification_log?on_conflict=user_id,kind,period', {
          method: 'POST',
          headers: { ...db.headers, Prefer: 'return=representation,resolution=ignore-duplicates' },
          body: JSON.stringify({ user_id: p.user_id, kind: d.kind, period: d.period }),
        });
        if (!claim.ok) throw new Error('notification_log ' + claim.status);
        if (!(await claim.json()).length) {
          result.skipped++;
          continue;
        }
        const r = await pushToUser(p.user_id, d.payload, vapid, { supabaseUrl: env.SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY });
        if (r.sent) result.sent++;
        else result.failed++;
      }
    } catch (e) {
      // One bad row never stops everyone else's reminders.
      result.failed++;
      log('reminders: user skipped —', e.message);
    }
  }
  return result;
}

export default async (request) => {
  let body = null;
  if (request.method === 'POST') body = await request.json().catch(() => null);
  if (!body || typeof body.next_run !== 'string') {
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  try {
    const result = await run({ request });
    console.log('reminders:', JSON.stringify(result));
  } catch (e) {
    console.error('reminders failed:', e.message);
  }
  return new Response(null, { status: 204 });
};
