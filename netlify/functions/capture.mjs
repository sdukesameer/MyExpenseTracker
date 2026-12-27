// ---------------------------------------------------------------------------
//  Auto-capture: a bank alert in, a pending expense and a notification out
//
//  People forget to log what they spend, and the bank has already written it
//  down for them. The phone (an SMS-forwarding automation) or Gmail (the
//  Apps Script in scripts/gmail-capture.gs) posts each alert here. It is read
//  with plain regular expressions — netlify/lib/txnparse.mjs, no AI, so it
//  stays free at any volume — filed as a pending row in captured_expenses,
//  and the phone is told "₹450 · SWIGGY — what was it for?". The app then
//  asks only for the note and the type.
//
//  Nothing here creates an expense. A captured alert is a guess until the
//  person confirms it, so it waits in its own table and reaches no total,
//  budget or export until then.
//
//  Who is posting: forwarders cannot sign in, so each person has a capture
//  key (capture_keys, supabase/capture.sql) and the key is the identity. It
//  can only add rows to its owner's own inbox, which is why a plain lookup
//  with the service key is enough.
//
//  Called from outside the app — Apps Script, Tasker, iOS Shortcuts — so
//  every response carries permissive CORS headers. There are no cookies and
//  no ambient credentials to protect: the key travels with each request.
//
//    GET      { ready, push, pushKey } — whether this deployment can capture,
//             and the VAPID public key the browser subscribes with
//    OPTIONS  204, the CORS preflight
//    POST     the alert; see the handler for the accepted shapes
//    POST     { "ping": true, "source": "email" } (or the text "ping") — a
//             connection test: proves the forwarder reaches here with a good
//             key, files nothing, and shows up in the app as "last heard from"
// ---------------------------------------------------------------------------

import { parseBankMessage, fingerprint } from '../lib/txnparse.mjs';
import { vapidFromEnv, pushToUser } from '../lib/webpush.mjs';
// The app's own naming rules, so the phone and Home always say the same thing.
import { shopName } from '../../src/features/capture/shops.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Capture-Key',
  'Access-Control-Max-Age': '86400',
};

// A bank SMS is under 300 characters and an alert email's text under 3000.
// Anything far past that is not an alert, and the raw cap stops a large body
// being parsed as JSON just to be refused.
const MAX_TEXT = 5000;
const MAX_RAW = 20000;

// A synchronous Netlify function is killed at 10s, and a push service that
// is slow to answer must not take the capture down with it — the row is
// already saved by then, and the app shows it on next open regardless.
const PUSH_BUDGET_MS = 4000;
// Your name for a shop is worth a short wait; the bank's name will do without it.
const NAMES_BUDGET_MS = 1500;

// A delivery may arrive a little ahead of this server's clock.
const CLOCK_SKEW_MS = 5 * 60 * 1000;

const TEXT_FIELDS = ['text', 'message', 'body', 'sms', 'content'];

export default async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;

  if (request.method === 'GET') {
    // The public key is public by design — the browser needs it to subscribe.
    // Nothing else about the configuration is anybody's business.
    const vapid = vapidFromEnv(request);
    return json({
      ready: Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY),
      push: Boolean(vapid),
      pushKey: vapid ? vapid.publicKey : null,
    });
  }
  if (request.method !== 'POST') return json({ error: 'GET or POST only' }, 405);

  const url = new URL(request.url);

  // Header first. The query string is for automations that cannot set one,
  // and it is the weaker choice: URLs end up in logs.
  const key = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
    || (request.headers.get('x-capture-key') || '').trim()
    || (url.searchParams.get('key') || '').trim();
  if (!key) return json({ error: 'Missing capture key' }, 401);

  // Name what is actually missing, as admin.mjs does.
  const missing = [];
  if (!SUPABASE_URL) missing.push('SUPABASE_URL');
  if (!SUPABASE_SERVICE_ROLE_KEY) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (missing.length) {
    return json({
      error: 'Not configured: ' + missing.join(' and ') + ' ' +
        (missing.length === 1 ? 'is' : 'are') + ' not set in Netlify.',
      missing,
    }, 501);
  }

  if (Number(request.headers.get('content-length')) > MAX_RAW) {
    return json({ error: 'Message too long (max ' + MAX_TEXT + ' characters)' }, 413);
  }
  const raw = await request.text();
  if (raw.length > MAX_RAW) {
    return json({ error: 'Message too long (max ' + MAX_TEXT + ' characters)' }, 413);
  }

  const input = readBody(raw, request.headers.get('content-type') || '', url);
  if (input.error) return json({ error: input.error }, 400);
  const text = input.text.replace(/\r\n?/g, '\n').trim();
  const ping = input.ping || /^ping$/i.test(text);
  if (!text && !ping) return json({ error: 'No message text' }, 400);
  if (text.length > MAX_TEXT) {
    return json({ error: 'Message too long (max ' + MAX_TEXT + ' characters)' }, 413);
  }

  // A key that could never have been issued is refused without a round trip.
  if (!/^[\x21-\x7e]{32,200}$/.test(key)) return json({ error: 'Unknown capture key' }, 401);

  const rest = SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1';
  const svc = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY,
    'Content-Type': 'application/json',
  };

  try {
    // ---- 1. whose inbox ---------------------------------------------------
    // select=* rather than naming last_seen: a database that has not had
    // the column added yet must still capture.
    const found = await fetch(rest + '/capture_keys?key=eq.' + encodeURIComponent(key) +
      '&select=*', { headers: svc });
    if (!found.ok) return dbFailure(found);
    const owner = (await found.json())[0];
    if (!owner || !owner.user_id) return json({ error: 'Unknown capture key' }, 401);
    const userId = owner.user_id;
    const source = cleanSource(input.source);

    // Shown in the app as "last heard from", per source, which is how
    // somebody tells a forwarder that has quietly stopped from a quiet week.
    const touch = (result) => touchKey(rest, svc, owner, source, result);

    if (ping) {
      await touch('test ping');
      return json({ ok: true, ping: true, captured: false, source,
        message: 'Connected — this ' + source + ' forwarder reaches the tracker.' });
    }

    // ---- 2. what it says --------------------------------------------------
    // "Today" is the day the alert was received, not the day it was
    // forwarded: the Gmail script can run hours later, and an alert with no
    // date of its own should land on the day it arrived.
    const now = receivedAt(input.receivedAt);
    const parsed = parseBankMessage(text, { now });
    if (parsed.kind !== 'debit') {
      await touch('ignored: ' + parsed.reason);
      return json({ ok: true, captured: false, reason: parsed.reason });
    }

    // ---- 3. file it, once -------------------------------------------------
    // A ride paid by UPI or card is told twice, by Uber or Rapido and by the
    // bank, with nothing in common but the payee, the amount and the day. A card
    // payment is told twice by the bank, by SMS and by email.
    if (await hasTwin(rest, svc, userId, parsed)) {
      await touch('duplicate');
      return json({ ok: true, captured: false, duplicate: true });
    }

    const saved = await fetch(rest + '/captured_expenses?on_conflict=user_id,fingerprint&select=id', {
      method: 'POST',
      headers: Object.assign({}, svc, { Prefer: 'return=representation,resolution=ignore-duplicates' }),
      body: JSON.stringify({
        user_id: userId,
        amount: parsed.amount,
        txn_date: parsed.date,
        merchant: parsed.merchant,
        account: parsed.account,
        source,
        // The whole message, not a preview: the app looks for your own
        // expense type names in it ("Instamart" in a Swiggy-card alert).
        raw_text: text.slice(0, MAX_TEXT),
        fingerprint: fingerprint(parsed, text),
      }),
    });
    if (!saved.ok) {
      await touch('error');
      return dbFailure(saved);
    }
    const row = (await saved.json())[0];

    // The SMS and the email for one payment, or a forwarder retrying: already
    // filed, and already notified about.
    if (!row) {
      await touch('duplicate');
      return json({ ok: true, captured: false, duplicate: true });
    }
    await touch('captured');

    // ---- 4. tell the phone ------------------------------------------------
    let pushed = 0;
    const vapid = vapidFromEnv(request);
    if (vapid) {
      const shop = parsed.merchant
        ? shopName(parsed.merchant, await withDeadline(shopNames(rest, svc, userId), NAMES_BUDGET_MS) || {})
        : '';
      const payload = {
        title: '₹' + rupees(parsed.amount) + (shop ? ' · ' + shop : ''),
        body: 'What was it for? Tap to file it.',
        url: '/?capture=' + row.id,
        tag: 'capture-' + row.id,
      };
      const result = await withDeadline(
        pushToUser(userId, payload, vapid,
          { supabaseUrl: SUPABASE_URL, serviceKey: SUPABASE_SERVICE_ROLE_KEY }),
        PUSH_BUDGET_MS);
      pushed = (result && result.sent) || 0;
    }

    return json({
      ok: true,
      captured: true,
      id: row.id,
      amount: parsed.amount,
      date: parsed.date,
      merchant: parsed.merchant,
      account: parsed.account,
      pushed,
    }, 201);
  } catch (err) {
    return json({ error: 'That failed: ' + (err.message || String(err)) }, 500);
  }
};

/* ------------------------------------------------------------------------ */

// The SMS and the email for one card payment carry no shared reference, and
// their clocks can differ by a second. Two different references are two payments.
const SAME_MOMENT_S = 5;
const samePayment = (a, b) => a.at != null && b.at != null && Math.abs(a.at - b.at) <= SAME_MOMENT_S &&
  Boolean(a.account) && a.account === b.account && !(a.ref && b.ref && a.ref !== b.ref);

// Is this payment already filed from its other message? For a bank alert that
// is the same card at the same moment. For a ride it is the other half, receipt
// or bank alert, and only the opposite kind counts, so two rides at the same
// fare both stay. A ride paid from Uber Cash has no other half: a bank alert
// for that amount is a top-up. If the look-up fails the payment is filed; a
// repeat can be dismissed.
async function hasTwin(rest, svc, userId, parsed) {
  if ((!parsed.merchant && parsed.at == null) || parsed.prepaid) return false;
  const day = (n) => new Date(Date.parse(parsed.date + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
  const mine = rest + '/captured_expenses?user_id=eq.' + encodeURIComponent(userId);
  try {
    const res = await fetch(mine + '&amount=eq.' + parsed.amount + '&txn_date=gte.' + day(-1) +
      '&txn_date=lte.' + day(1) + '&select=id,raw_text', { headers: svc });
    if (!res.ok) return false;
    const twin = (await res.json()).find((row) => {
      const other = parseBankMessage(row.raw_text);
      if (samePayment(parsed, other)) return true;
      if (Boolean(other.receipt) === Boolean(parsed.receipt) || other.prepaid) return false;
      return parsed.receipt ? paidTo(other.merchant, parsed.payees) : paidTo(parsed.merchant, other.payees);
    });
    if (!twin) return false;
    // The bank knew only the driver. While it waits, call it what it was.
    if (parsed.receipt) {
      await fetch(mine + '&id=eq.' + twin.id + '&status=eq.pending', {
        method: 'PATCH', headers: svc, body: JSON.stringify({ merchant: parsed.merchant }),
      });
    }
    return true;
  } catch (e) {
    return false;
  }
}

// "MANAS MONDA" is Manas Mondal: banks cut names short, and handles glue them.
function paidTo(merchant, payees) {
  const squash = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');
  const name = squash(merchant);
  return payees.map(squash).some((p) => p.length >= 4 && (name.includes(p) || (name.length >= 6 && p.startsWith(name))));
}

// Every forwarder sends something different. Apps Script and most webhooks
// send JSON; HTML forms and some SMS apps send form fields; Tasker and iOS
// Shortcuts are happiest posting the message itself as the whole body, often
// with no content type at all — so a body that merely looks like JSON is
// tried as JSON before it is taken as text.
function readBody(raw, contentType, url) {
  const fromQuery = {
    source: url.searchParams.get('source') || '',
    receivedAt: url.searchParams.get('receivedAt') || '',
  };
  const pick = (get) => {
    for (const f of TEXT_FIELDS) {
      const v = get(f);
      if (v != null && v !== '') return String(v);
    }
    return '';
  };

  if (/application\/x-www-form-urlencoded/i.test(contentType)) {
    const form = new URLSearchParams(raw);
    return {
      text: pick((f) => form.get(f)),
      source: form.get('source') || fromQuery.source,
      receivedAt: form.get('receivedAt') || fromQuery.receivedAt,
    };
  }

  const isJson = /\bjson\b/i.test(contentType);
  if (isJson || /^\s*\{/.test(raw)) {
    let body = null;
    try { body = JSON.parse(raw); } catch (e) { /* fall through */ }
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      return {
        text: pick((f) => (typeof body[f] === 'string' || typeof body[f] === 'number') ? body[f] : null),
        source: typeof body.source === 'string' ? body.source : fromQuery.source,
        receivedAt: body.receivedAt != null ? body.receivedAt : fromQuery.receivedAt,
        ping: body.ping === true,
      };
    }
    if (isJson) return { error: 'Expected a JSON object like { "text": "..." }' };
  }

  return { text: raw, source: fromQuery.source, receivedAt: fromQuery.receivedAt };
}

function cleanSource(value) {
  const source = String(value || '').trim().toLowerCase();
  return /^[a-z]{1,16}$/.test(source) ? source : 'api';
}

/** The names this person gave shops in the app (user_profiles.settings.shopNames), or {}. */
async function shopNames(rest, svc, userId) {
  const res = await fetch(rest + '/user_profiles?user_id=eq.' + encodeURIComponent(userId) +
    '&select=names:settings->shopNames', { headers: svc });
  if (!res.ok) return {};
  const names = (await res.json())[0]?.names;
  return names && typeof names === 'object' ? names : {};
}

/**
 * Record when each forwarder was last heard from and what came of it:
 * capture_keys.last_seen = { sms: { at, result }, email: { … } }. Never fails
 * a capture — a database without the last_seen column (capture.sql not
 * re-run) still gets last_used_at.
 */
async function touchKey(rest, svc, owner, source, result) {
  const at = new Date().toISOString();
  const target = rest + '/capture_keys?user_id=eq.' + encodeURIComponent(owner.user_id);
  const headers = Object.assign({}, svc, { Prefer: 'return=minimal' });
  const patch = (body) => fetch(target, { method: 'PATCH', headers, body: JSON.stringify(body) });
  try {
    if ('last_seen' in owner) {
      const seen = Object.assign({}, owner.last_seen && typeof owner.last_seen === 'object'
        ? owner.last_seen : {});
      seen[source] = { at, result: String(result).slice(0, 120) };
      const res = await patch({ last_used_at: at, last_seen: seen });
      if (res.ok) return;
    }
    await patch({ last_used_at: at });
  } catch (e) { /* only bookkeeping */ }
}

// An ISO string or epoch milliseconds. Epoch seconds too, since that is what
// Tasker hands out. Anything unreadable, or ahead of this clock, is ignored
// and the alert is dated by its arrival here instead.
function receivedAt(value) {
  const now = Date.now();
  if (value == null || value === '') return now;
  let t;
  if (typeof value === 'number' || /^\d+(\.\d+)?$/.test(String(value).trim())) {
    t = Number(value);
    if (t < 1e11) t *= 1000;
  } else {
    t = Date.parse(String(value));
  }
  if (!Number.isFinite(t) || t < Date.UTC(2000, 0, 1) || t > now + CLOCK_SKEW_MS) return now;
  return Math.min(t, now);
}

// Indian grouping by hand: 1,23,456.50, and no decimals on a whole amount.
// Not toLocaleString — the result would then depend on the ICU data the
// runtime happens to ship with.
function rupees(n) {
  const fixed = Number.isInteger(n) ? String(n) : n.toFixed(2);
  const [int, frac] = fixed.split('.');
  const head = int.slice(0, -3);
  const grouped = head ? head.replace(/\B(?=(\d{2})+$)/g, ',') + ',' + int.slice(-3) : int;
  return grouped + (frac ? '.' + frac : '');
}

// The push requests are left to finish or die with the container; only the
// waiting stops.
function withDeadline(promise, ms) {
  let timer;
  return Promise.race([
    promise.catch(() => null),
    new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); }),
  ]).finally(() => clearTimeout(timer));
}

// PostgREST answers 404 for a table it has never heard of, which here means
// the migration has not been run — a setup step, not an outage.
async function dbFailure(res) {
  if (res.status === 404) {
    return json({ error: 'Not set up: run supabase/capture.sql in the Supabase SQL editor.' }, 501);
  }
  const detail = (await res.text().catch(() => '')).slice(0, 200);
  return json({ error: 'The database refused that (' + res.status + ')', detail }, 502);
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json' }, CORS),
  });
}
