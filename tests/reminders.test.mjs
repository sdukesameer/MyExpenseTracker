// Run from the repo root:  node tests/reminders.test.mjs
//
// The scheduled notifications (netlify/functions/reminders.mjs). decide() is
// pure, so most of this drives it directly; the last part runs a whole pass
// against a fake PostgREST to prove the at-most-once claim and the guards.
import { decide, isDue, istParts, readNotify, run } from '../netlify/functions/reminders.mjs';
import { generateVapidKeys } from '../netlify/lib/webpush.mjs';

let fails = 0;
function check(label, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  const ok = g === w;
  if (!ok) fails++;
  console.log((ok ? '  ✓ ' : '  ✗ ') + label + (ok ? '' : '\n      got  ' + g + '\n      want ' + w));
}

// Sunday 20 Dec 2026, 21:05 IST.
const NOW = Date.UTC(2026, 11, 20, 15, 35);
const kinds = (list) => list.map((d) => d.kind + ':' + d.period);
const on = (notify, extra = {}) => ({ notify: { hour: 21, daily: false, pending: false, budget: false, recurring: false, weekly: false, ...notify }, ...extra });

console.log('\nclock');
check('IST parts', istParts(NOW), { date: '2026-12-20', year: 2026, month: 12, day: 20, hour: 21, weekday: 0 });
check('18:30 UTC on the 31st is already the 1st in India', istParts(Date.UTC(2026, 7, 31, 18, 30)).date, '2026-09-01');

console.log('\nsettings');
check('defaults: waiting payments, budget + recurring on, daily + weekly off, 9 pm', readNotify({}), { daily: false, pending: true, hour: 21, budget: true, recurring: true, weekly: false });
check('a bad hour falls back', readNotify({ notify: { hour: 99 } }).hour, 21);
check('a string hour is not trusted', readNotify({ notify: { hour: '21' } }).hour, 21);
check('due only at the chosen hour', [isDue(on({ daily: true }), NOW), isDue(on({ daily: true, hour: 8 }), NOW)], [true, false]);
check('nothing wanted, nothing due', isDue(on({}), NOW), false);
check('null settings do not throw', decide({ now: NOW, settings: null }).length >= 0, true);

console.log('\ndaily');
check('nothing logged today → a nudge', kinds(decide({ now: NOW, settings: on({ daily: true }), expenses: [{ amount: 50, date: '2026-12-19' }] })), ['daily:2026-12-20']);
check('something logged today → quiet', decide({ now: NOW, settings: on({ daily: true }), expenses: [{ amount: 50, date: '2026-12-20' }] }).length, 0);
check('the wrong hour → quiet', decide({ now: NOW, settings: on({ daily: true, hour: 9 }) }).length, 0);
check('the nudge opens the Add sheet', decide({ now: NOW, settings: on({ daily: true }) })[0].payload.url, '/?add=1');

console.log('\npayments waiting');
const waiting = [{ amount: '1172.00' }, { amount: '25.00' }, { amount: '37.55' }];
const waits = (pending, notify = {}) => decide({ now: NOW, settings: on({ pending: true, ...notify }), pending });
check('says how many and how much', waits(waiting).map((d) => [d.payload.title, d.payload.url]), [['3 payments waiting, ₹1,235', '/']]);
check('it sounds again when last night\'s is still unread', waits(waiting)[0].payload.renotify, true);
check('one is not "payments"', waits([{ amount: 80 }])[0].payload.title, '1 payment waiting, ₹80');
check('none waiting → quiet', waits([]).length, 0);
check('switched off → quiet', waits(waiting, { pending: false }).length, 0);
check('the wrong hour → quiet', waits(waiting, { hour: 9 }).length, 0);
check('on by itself is enough to be due', isDue(on({ pending: true }), NOW), true);
check('one nudge, not two, when nothing was logged either', kinds(waits(waiting, { daily: true })), ['daily:2026-12-20:pending']);
check('the plain nudge still comes when nothing waits', kinds(waits([], { daily: true })), ['daily:2026-12-20']);

console.log('\nbudget');
const budget = { monthly_billed_budget: 0, monthly_unbilled_budget: 10000 };
const spent = (n, billed = false) => [{ amount: n, date: '2026-12-05', billed }];
check('under every level → quiet', decide({ now: NOW, settings: on({ budget: true }), budget, expenses: spent(8000) }).length, 0);
check('91% → the 90% level', kinds(decide({ now: NOW, settings: on({ budget: true }), budget, expenses: spent(9100) })), ['budget:2026-12:total:90']);
check('over → only the highest level, once', kinds(decide({ now: NOW, settings: on({ budget: true }), budget, expenses: spent(12000) })), ['budget:2026-12:total:100']);
check('over says by how much', decide({ now: NOW, settings: on({ budget: true }), budget, expenses: spent(12000) })[0].payload.body, 'Over by ₹2,000.');
check('last month does not count', decide({ now: NOW, settings: on({ budget: true }), budget, expenses: [{ amount: 9500, date: '2026-11-30' }] }).length, 0);
check('no budget set → quiet', decide({ now: NOW, settings: on({ budget: true }), budget: null, expenses: spent(99999) }).length, 0);
check('custom levels', kinds(decide({ now: NOW, settings: on({ budget: true }, { alertRules: [{ scope: 'total', percent: 50 }] }), budget, expenses: spent(6000) })), ['budget:2026-12:total:50']);
const split = { monthly_billed_budget: 1000, monthly_unbilled_budget: 10000 };
check('billed scope on its own budget', kinds(decide({ now: NOW, settings: on({ budget: true }), budget: split, expenses: spent(1100, true) })), ['budget:2026-12:billed:100']);
check('billing tracking off → total only', kinds(decide({ now: NOW, settings: on({ budget: true }, { trackBilling: false }), budget: split, expenses: spent(1100, true) })), []);

console.log('\nrecurring');
const rule = (day, extra = {}) => ({ amount: 18000, note: 'House rent', type: 'Rent', day_of_month: day, active: true, last_added_year: null, last_added_month: null, ...extra });
check('due today', kinds(decide({ now: NOW, settings: on({ recurring: true }), recurring: [rule(20)] })), ['recurring:2026-12-20']);
check('names the one', decide({ now: NOW, settings: on({ recurring: true }), recurring: [rule(20)] })[0].payload.title, 'House rent is due today');
check('already added this month → quiet', decide({ now: NOW, settings: on({ recurring: true }), recurring: [rule(20, { last_added_year: 2026, last_added_month: 12 })] }).length, 0);
check('another day → quiet', decide({ now: NOW, settings: on({ recurring: true }), recurring: [rule(21)] }).length, 0);
check('paused → quiet', decide({ now: NOW, settings: on({ recurring: true }), recurring: [rule(20, { active: false })] }).length, 0);
const feb28 = Date.UTC(2027, 1, 28, 15, 35);
check('a day-31 rule falls due on 28 Feb', kinds(decide({ now: feb28, settings: on({ recurring: true }), recurring: [rule(31)] })), ['recurring:2027-02-28']);
check('two at once are one push', decide({ now: NOW, settings: on({ recurring: true }), recurring: [rule(20), rule(20, { amount: 799, note: 'Broadband' })] })[0].payload.title, '2 recurring expenses due today');

console.log('\nweekly');
const week = [
  { amount: 300, date: '2026-12-20', type: 'Food' }, { amount: 700, date: '2026-12-14', type: 'Travel' },
  { amount: 500, date: '2026-12-13', type: 'Food' }, { amount: 500, date: '2026-12-07', type: 'Food' },
];
const weekly = decide({ now: NOW, settings: on({ weekly: true }), expenses: week });
check('Sunday → a summary', kinds(weekly), ['weekly:2026-12-20']);
check('this week vs last, top category', [weekly[0].payload.title, weekly[0].payload.body], ['This week: ₹1,000', 'The same as last week, most on Travel']);
check('not on a Saturday', decide({ now: NOW - 86400e3, settings: on({ weekly: true }), expenses: week }).length, 0);

console.log('\nwhole run, against a fake database');
const keys = generateVapidKeys();
const env = { SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc' };
process.env.VAPID_PUBLIC_KEY = keys.publicKey;
process.env.VAPID_PRIVATE_KEY = keys.privateKey;
const UID = '00000000-0000-4000-8000-000000000001';

function fakeDb({ logTable = true, settings = on({ daily: true }), captured = [] } = {}) {
  const log = new Set();
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push((init.method || 'GET') + ' ' + u.pathname.replace('/rest/v1', ''));
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (u.pathname.endsWith('/notification_log')) {
      if (!logTable) return json({ message: 'relation does not exist' }, 404);
      if (init.method === 'POST') {
        const row = JSON.parse(init.body);
        const k = row.user_id + row.kind + row.period;
        if (log.has(k)) return json([]);
        log.add(k);
        return json([row], 201);
      }
      return json([]);
    }
    if (u.pathname.endsWith('/push_subscriptions')) {
      if (u.searchParams.get('select') === 'user_id') {
        // Only ever asked about people already known to be due.
        if (!/^in\./.test(u.searchParams.get('user_id') ?? '')) return json({ message: 'unbounded subscription scan' }, 400);
        return json([{ user_id: UID }, { user_id: UID }, { user_id: 'not-a-uuid' }]);
      }
      return json([]); // no devices: pushToUser reports 0 sent, which is fine here
    }
    if (u.pathname.endsWith('/user_profiles')) {
      calls.push('profiles ' + u.search)
      return json([{ user_id: UID, settings }, { user_id: '00000000-0000-4000-8000-000000000002', settings: on({ daily: true }) }]);
    }
    if (u.pathname.endsWith('/captured_expenses')) {
      calls.push('captured ' + decodeURIComponent(u.search));
      return captured ? json(captured) : json({ message: 'relation does not exist' }, 404);
    }
    if (u.pathname.endsWith('/expenses')) return json([]);
    return json([]);
  };
  return { log, calls };
}

let db = fakeDb();
let r = await run({ env, now: NOW, log: () => {} });
check('claims the daily nudge once', [...db.log], [UID + 'daily2026-12-20']);
check('one user, de-duplicated', r.users, 1);
check('only due people are read, by hour, ordered', db.calls.some((c) => c.startsWith('profiles ') && /hour/.test(decodeURIComponent(c)) && /order=user_id/.test(c)), true);
check('a due person with no device is not counted', r.users, 1);
r = await run({ env, now: NOW, log: () => {} });
check('a second run in the same hour skips it', r.skipped, 1);
db = fakeDb({ settings: on({ pending: true }), captured: waiting });
r = await run({ env, now: NOW, log: () => {} });
check('waiting payments are claimed under a kind the table already allows', [...db.log], [UID + 'daily2026-12-20:pending']);
check('only that person\'s pending ones are read', db.calls.some((c) => c.startsWith('captured ') && c.includes('user_id=eq.' + UID) && c.includes('status=eq.pending')), true);
r = await run({ env, now: NOW, log: () => {} });
check('…and never told twice in a night', r.skipped, 1);
db = fakeDb({ settings: on({ daily: true, pending: true }), captured: null });
r = await run({ env, now: NOW, log: () => {} });
check('without auto-capture the rest still works', [[...db.log], r.failed], [[UID + 'daily2026-12-20'], 1]);
db = fakeDb({ logTable: false });
r = await run({ env, now: NOW, log: () => {} });
check('without notification_log nothing is sent', [r.skipped, db.calls.some((c) => c.includes('push_subscriptions'))], ['notification_log missing — run supabase/notify.sql', false]);
check('no service key → nothing at all', await run({ env: {}, now: NOW }), { skipped: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set' });

const handler = (await import('../netlify/functions/reminders.mjs')).default;
db = fakeDb();
const res = await handler(new Request('https://x.netlify.app/.netlify/functions/reminders'));
check('a plain GET does no work', [res.status, db.calls.length], [200, 0]);

console.log(fails ? `\n${fails} failed\n` : '\nall passed\n');
process.exit(fails ? 1 : 0);
