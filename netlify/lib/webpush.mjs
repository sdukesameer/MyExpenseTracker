// ---------------------------------------------------------------------------
//  Web Push, with nothing but node:crypto
//
//  Phone notifications without an app store: Android Chrome, desktop
//  browsers, and iPhone on iOS 16.4+ once the app is added to the Home
//  Screen. Free — the browser vendors run the push services.
//
//  Used by auto-capture: a bank alert arrives at netlify/functions/capture.mjs
//  and this is what makes the phone say "₹450 · SWIGGY — what was it for?".
//
//  Written out rather than pulled in as the `web-push` package because this
//  site has no runtime dependencies and no build step (netlify.toml installs
//  with --omit=dev), and the whole protocol is two short RFCs:
//
//    RFC 8292  VAPID — an ES256-signed JWT proving which server is sending
//    RFC 8291  the payload, encrypted to the browser's key (aes128gcm,
//              RFC 8188), so the push service cannot read it
//
//  tests/webpush.test.mjs decrypts what this produces with the browser's
//  side of the exchange and verifies the signature, so a mistake here fails
//  a test rather than silently dropping every notification.
//
//  Keys: `node scripts/vapid-keys.mjs` prints a pair. Keys from
//  `npx web-push generate-vapid-keys` are the same format and work too.
// ---------------------------------------------------------------------------

import crypto from 'node:crypto';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
// Node's decoder accepts both alphabets and optional padding, so a key pasted
// in standard base64 still works.
const unb64u = (s) => Buffer.from(String(s || ''), 'base64url');
const pad32 = (buf) => Buffer.concat([Buffer.alloc(Math.max(0, 32 - buf.length)), buf]);

export function generateVapidKeys() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  // getPrivateKey() drops leading zero bytes (about 1 key in 256), so pad
  // the scalar back to the 32 bytes every reader of the key expects.
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(pad32(ecdh.getPrivateKey())) };
}

// The VAPID settings from Netlify's environment, or null when push is not
// set up. `subject` must be https: or mailto: — Apple refuses anything else,
// localhost included. Unset, the site's own https origin is the natural
// contact; the .invalid address is only for local runs, where nothing real
// is being sent to Apple anyway.
export function vapidFromEnv(request) {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return null;

  let subject = String(VAPID_SUBJECT || '').trim();
  if (!/^(https:|mailto:)/.test(subject)) {
    let origin = '';
    try { origin = new URL(request.url).origin; } catch (e) { /* no request */ }
    subject = /^https:\/\//.test(origin) && !/localhost/.test(origin) ? origin
      : 'mailto:push@expense-tracker.invalid';
  }
  return { publicKey: b64u(unb64u(VAPID_PUBLIC_KEY)), privateKey: VAPID_PRIVATE_KEY, subject };
}

function signingKey(publicKey, privateKey) {
  const pub = unb64u(publicKey);
  // A key saved before generateVapidKeys padded it may be a byte or two short.
  const raw = unb64u(privateKey);
  const d = raw.length > 0 && raw.length < 32 ? pad32(raw) : raw;
  if (pub.length !== 65 || pub[0] !== 4) {
    throw new Error('VAPID_PUBLIC_KEY is not an uncompressed P-256 public key');
  }
  if (d.length !== 32) throw new Error('VAPID_PRIVATE_KEY is not a P-256 private key');
  return crypto.createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)), d: b64u(d) },
    format: 'jwk',
  });
}

// The Authorization header. The audience is the push service's origin, so a
// token minted for Google's service is useless at Apple's and vice versa.
export function vapidHeader(endpoint, vapid, now = Date.now()) {
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + 12 * 3600,
    sub: vapid.subject,
  }));
  const unsigned = head + '.' + claims;
  const sig = crypto.sign('sha256', Buffer.from(unsigned), {
    key: signingKey(vapid.publicKey, vapid.privateKey),
    dsaEncoding: 'ieee-p1363',
  });
  return 'vapid t=' + unsigned + '.' + b64u(sig) + ', k=' + vapid.publicKey;
}

// RFC 8291: one aes128gcm record, encrypted to the subscription's keys.
// `salt` and `ecdh` are injectable only so the test can be deterministic.
export function encryptPayload(text, keys, { salt = crypto.randomBytes(16), ecdh = null } = {}) {
  const uaPublic = unb64u(keys && keys.p256dh);
  const authSecret = unb64u(keys && keys.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('Bad subscription keys');

  const server = ecdh || crypto.createECDH('prime256v1');
  if (!ecdh) server.generateKeys();
  const asPublic = server.getPublicKey();
  const shared = server.computeSecret(uaPublic);

  const hkdf = (ikm, saltBuf, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, saltBuf, info, len));
  const ikm = hkdf(shared, authSecret,
    Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32);
  const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);

  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  // 0x02 marks the last (here, only) record.
  const sealed = Buffer.concat([
    cipher.update(Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, sealed]);
}

// Sends one notification. Resolves to { ok, status, gone, reason } and never
// throws for an HTTP failure. `gone` means the browser dropped this
// subscription (app removed, permission revoked) and it should be deleted.
// The browsers' push services. An endpoint is whatever the signed-in browser
// handed save_push_subscription(), so without this anybody could register an
// arbitrary https:// URL and have this function POST to it on every capture.
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/i;

export function isPushEndpoint(endpoint) {
  try {
    const url = new URL(String(endpoint || ''));
    return url.protocol === 'https:' && !url.port && PUSH_HOSTS.test(url.hostname);
  } catch (e) {
    return false;
  }
}

export async function sendPush(sub, payload, vapid, { ttl = 24 * 3600, urgency = 'normal' } = {}) {
  if (!isPushEndpoint(sub.endpoint)) {
    return { ok: false, status: 0, gone: false, reason: 'not a push service endpoint' };
  }
  let res;
  try {
    const body = encryptPayload(JSON.stringify(payload), sub.keys || sub);
    res = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        TTL: String(ttl),
        Urgency: urgency,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        Authorization: vapidHeader(sub.endpoint, vapid),
      },
      body,
    });
  } catch (e) {
    return { ok: false, status: 0, gone: false, reason: e.message };
  }
  const gone = res.status === 404 || res.status === 410;
  const reason = res.ok ? '' : (await res.text().catch(() => '')).slice(0, 200);
  return { ok: res.ok, status: res.status, gone, reason };
}

// Every device one person has turned notifications on for, through
// Supabase's REST API with the service key. Subscriptions the push service
// reports gone are deleted on the way, so the list cleans itself.
//
// Resolves to { devices, sent, failed, reasons }.
export async function pushToUser(userId, payload, vapid, { supabaseUrl, serviceKey }) {
  const rest = supabaseUrl.replace(/\/+$/, '') + '/rest/v1';
  const headers = {
    apikey: serviceKey,
    Authorization: 'Bearer ' + serviceKey,
    'Content-Type': 'application/json',
  };

  const list = await fetch(
    rest + '/push_subscriptions?user_id=eq.' + encodeURIComponent(userId) +
    '&select=endpoint,p256dh,auth',
    { headers }
  );
  if (!list.ok) return { devices: 0, sent: 0, failed: 0, reasons: ['lookup ' + list.status], lookupFailed: true };
  const subs = await list.json();

  const results = await Promise.all(subs.map((s) => sendPush(s, payload, vapid)));

  let sent = 0;
  let failed = 0;
  const reasons = [];
  for (let i = 0; i < subs.length; i++) {
    const r = results[i];
    if (r.ok) { sent++; continue; }
    if (r.gone) {
      await fetch(rest + '/push_subscriptions?endpoint=eq.' + encodeURIComponent(subs[i].endpoint), {
        method: 'DELETE',
        headers: Object.assign({}, headers, { Prefer: 'return=minimal' }),
      }).catch(() => {});
      continue;
    }
    failed++;
    reasons.push(r.status + ' ' + r.reason);
  }
  return { devices: subs.length, sent, failed, reasons };
}
