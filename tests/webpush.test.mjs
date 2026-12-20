// Run from the repo root:  node tests/webpush.test.mjs
//
// Phone notifications, actually run. Web Push is written out by hand with
// node:crypto (netlify/lib/webpush.mjs), so the encryption is checked by
// decrypting it the way a phone would, and the VAPID token by verifying its
// signature — a mistake in either would otherwise fail silently, as every
// push service simply drops what it cannot read.
import crypto from 'node:crypto';

let fails = 0;
function check(label, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  const ok = g === w;
  if (!ok) fails++;
  console.log((ok ? '  ✓ ' : '  ✗ ') + label +
    (ok ? '' : '\n      got  ' + g + '\n      want ' + w));
}

const { generateVapidKeys, encryptPayload, vapidHeader, vapidFromEnv, pushToUser } =
  await import('../netlify/lib/webpush.mjs');
const b64u = (b) => Buffer.from(b).toString('base64url');

// A phone: its key pair and auth secret, as PushManager.subscribe() makes.
function phone() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } };
}

// RFC 8291 from the receiving side.
function decrypt(body, device) {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const asPublic = body.subarray(21, 21 + idlen);
  const sealed = body.subarray(21 + idlen);
  const shared = device.ecdh.computeSecret(asPublic);
  const hkdf = (ikm, s, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
  const ikm = hkdf(shared, device.auth,
    Buffer.concat([Buffer.from('WebPush: info\0'), device.ecdh.getPublicKey(), asPublic]), 32);
  const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
  check('the padding delimiter marks the last record', plain[plain.length - 1], 2);
  return plain.subarray(0, plain.length - 1).toString('utf8');
}

console.log('\n[1] encryption');
{
  const device = phone();
  const text = JSON.stringify({ title: '₹450 · SWIGGY', body: 'What was it for? Tap to file it.' });
  const body = encryptPayload(text, device.keys);
  check('a phone can decrypt it, ₹ and · intact', decrypt(body, device), text);
  check('record size is 4096', body.readUInt32BE(16), 4096);
  check('the sender key is an uncompressed P-256 point', [body[20], body[21]], [65, 4]);

  const other = phone();
  let refused = false;
  try { decrypt(body, other); } catch (e) { refused = true; }
  check('a different phone cannot', refused, true);

  check('two sends of the same text differ (fresh salt and key)',
    encryptPayload(text, device.keys).equals(encryptPayload(text, device.keys)), false);

  let bad = false;
  try { encryptPayload('x', { p256dh: 'AAAA', auth: 'AAAA' }); } catch (e) { bad = true; }
  check('nonsense keys are refused rather than sent', bad, true);
}

console.log('\n[2] VAPID');
const vapidKeys = generateVapidKeys();
const vapid = { ...vapidKeys, subject: 'https://expenses.example' };
{
  const endpoint = 'https://web.push.apple.com/QGuQyavXutnMH8ZB';
  const now = Date.UTC(2026, 11, 4);
  const h = vapidHeader(endpoint, vapid, now);
  const m = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
  check('header shape is "vapid t=…, k=…"', Boolean(m), true);
  const [, head, claims, sig, k] = m;
  check('k is the public key', k, vapidKeys.publicKey);
  const c = JSON.parse(Buffer.from(claims, 'base64url'));
  check('audience is the push service origin', c.aud, 'https://web.push.apple.com');
  check('expires within 24 hours', c.exp - now / 1000 > 0 && c.exp - now / 1000 <= 86400, true);
  check('subject is passed through', c.sub, 'https://expenses.example');
  check('alg is ES256', JSON.parse(Buffer.from(head, 'base64url')).alg, 'ES256');

  const pub = Buffer.from(vapidKeys.publicKey, 'base64url');
  const key = crypto.createPublicKey({
    key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)) },
    format: 'jwk',
  });
  check('the signature verifies against the public key',
    crypto.verify('sha256', Buffer.from(head + '.' + claims),
      { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), true);
}

console.log('\n[3] configuration from the environment');
{
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_SUBJECT;
  check('no keys: push is off', vapidFromEnv(new Request('https://expenses.example/')), null);

  process.env.VAPID_PUBLIC_KEY = vapidKeys.publicKey;
  process.env.VAPID_PRIVATE_KEY = vapidKeys.privateKey;
  check('no subject: the site\'s own https origin',
    vapidFromEnv(new Request('https://expenses.example/.netlify/functions/capture')).subject,
    'https://expenses.example');
  check('locally: a mailto that goes nowhere',
    vapidFromEnv(new Request('http://localhost:8888/')).subject, 'mailto:push@expense-tracker.invalid');
  process.env.VAPID_SUBJECT = 'mailto:me@example.com';
  check('an explicit subject wins',
    vapidFromEnv(new Request('https://expenses.example/')).subject, 'mailto:me@example.com');
  // Pasted in standard base64 with padding, it still comes out base64url.
  process.env.VAPID_PUBLIC_KEY = Buffer.from(vapidKeys.publicKey, 'base64url').toString('base64');
  check('the public key is normalised to base64url',
    vapidFromEnv(new Request('https://expenses.example/')).publicKey, vapidKeys.publicKey);
}

console.log('\n[4] one person, every device');
{
  const good = phone();
  const gone = phone();
  const seen = { pushes: [], deleted: [] };
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = opts.method || 'GET';
    if (u.startsWith('https://fcm.googleapis.com/')) {
      seen.pushes.push({ url: u, headers: opts.headers, body: opts.body });
      return new Response(null, { status: u.endsWith('/gone') ? 410 : 201 });
    }
    if (u.includes('/push_subscriptions?user_id=eq.u-1')) {
      return Response.json([
        { endpoint: 'https://fcm.googleapis.com/fcm/send/good', ...good.keys },
        { endpoint: 'https://fcm.googleapis.com/fcm/send/gone', ...gone.keys },
      ]);
    }
    if (u.includes('/push_subscriptions?endpoint=eq.') && method === 'DELETE') {
      seen.deleted.push(decodeURIComponent(u.split('endpoint=eq.')[1]));
      return new Response(null, { status: 204 });
    }
    throw new Error('unexpected call: ' + method + ' ' + u);
  };

  const payload = { title: '₹450 · SWIGGY', body: 'What was it for? Tap to file it.', url: '/?capture=7', tag: 'capture-7' };
  const result = await pushToUser('u-1', payload, vapid,
    { supabaseUrl: 'https://project.supabase.co/', serviceKey: 'service-key' });
  check('both devices tried, one delivered', [result.devices, result.sent, result.failed], [2, 1, 0]);

  const p = seen.pushes.find((x) => x.url.endsWith('/good'));
  check('the phone reads the payload', JSON.parse(decrypt(p.body, good)), payload);
  check('sent as aes128gcm with a TTL',
    [p.headers['Content-Encoding'], Number(p.headers.TTL) > 0], ['aes128gcm', true]);
  check('a device the push service reports gone is deleted', seen.deleted,
    ['https://fcm.googleapis.com/fcm/send/gone']);
}

// ---------------------------------------------------------------------------
console.log('\nVAPID keys with a leading zero byte');
{
  // Node's getPrivateKey() drops leading zero bytes: about 1 key in 256
  // came out 31 bytes long, and every push signed with it failed.
  let full = 0;
  for (let i = 0; i < 2000; i++) {
    if (Buffer.from(generateVapidKeys().privateKey, 'base64url').length === 32) full++;
  }
  check('generated private keys are always 32 bytes', full, 2000);

  let ecdh;
  do { ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys(); } while (ecdh.getPrivateKey().length === 32);
  const pub = ecdh.getPublicKey();
  const short = { publicKey: pub.toString('base64url'),
    privateKey: ecdh.getPrivateKey().toString('base64url'), subject: 'mailto:a@b.invalid' };
  const token = vapidHeader('https://fcm.googleapis.com/fcm/send/x', short)
    .slice('vapid t='.length).split(',')[0];
  const [head, claims, sig] = token.split('.');
  const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256',
    x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  check('a key saved short still signs a valid token',
    crypto.verify('sha256', Buffer.from(head + '.' + claims),
      { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), true);
}

console.log(fails === 0
  ? '\n✅ All web push checks passed\n'
  : '\n❌ ' + fails + ' problem(s)\n');
process.exit(fails ? 1 : 0);
