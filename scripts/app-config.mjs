// ---------------------------------------------------------------------------
//  The browser's Supabase settings, resolved at build time
//
//  Everything returned here is compiled into the client bundle and delivered
//  to every visitor, so it is public by definition:
//
//    • the publishable (anon) key is designed to be public — RLS decides what
//      it can do, and every table has RLS on;
//    • the service_role key must NEVER come through here. It bypasses RLS, and
//      belongs only in Netlify's environment, read by netlify/functions/*.
//
//  The committed defaults keep `npm run dev` working with no .env. Set
//  SUPABASE_URL / SUPABASE_PROXY_URL / SUPABASE_ANON_KEY in Netlify to point a
//  deploy elsewhere. There is deliberately no VITE_ prefix: half the variables
//  in this project's environment are secrets, and "VITE_ means safe to inline"
//  is a dangerous convention to be uniform about.
// ---------------------------------------------------------------------------

export const DEFAULTS = {
  // The Supabase project itself. netlify/functions/* use this one directly.
  SUPABASE_URL: 'https://hjjpjcqzslqikopsbxwh.supabase.co',
  // A Cloudflare Worker in front of Supabase, because some Indian ISPs do not
  // route to *.supabase.co reliably. Blank to talk to Supabase directly.
  SUPABASE_PROXY_URL: 'https://supabase-proxy.sdukesameer.workers.dev',
  // Publishable key — public by design, see above.
  SUPABASE_ANON_KEY: 'sb_publishable_7dJnWY2k5asHPS1qpABHjw_MeQXUpIa',
};

export function looksLikeServiceKey(value) {
  const text = String(value || '');
  if (/service_role|sb_secret_/.test(text)) return true;
  const parts = text.split('.');
  if (parts.length !== 3) return false;
  try {
    return /"role"\s*:\s*"service_role"/.test(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return false;
  }
}

/** Resolve the public config from an environment, refusing anything secret. */
export function resolveAppConfig(env = process.env) {
  const out = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    const value = env[key];
    if (value === undefined || value === '') continue;
    if (looksLikeServiceKey(value)) {
      throw new Error(`${key} looks like a service_role / secret key. It would be compiled into ` +
        'the public bundle and bypass every row-level security policy. Refusing to build.');
    }
    if (key === 'SUPABASE_URL' && !/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/i.test(value)) {
      throw new Error(`SUPABASE_URL is "${value}", which is not a Supabase project URL. ` +
        'It must be https://<ref>.supabase.co — the proxy belongs in SUPABASE_PROXY_URL.');
    }
    if (key === 'SUPABASE_PROXY_URL' && !/^https:\/\/[^\s/]+\/?$/i.test(value)) {
      throw new Error(`SUPABASE_PROXY_URL must be an https origin, got "${value}".`);
    }
    out[key] = value.replace(/\/$/, '');
  }
  return out;
}

/** Origins the browser talks to, for the CSP's connect-src. */
export function connectOrigins(config) {
  const origins = new Set();
  for (const url of [config.SUPABASE_URL, config.SUPABASE_PROXY_URL]) {
    if (!url) continue;
    const { host } = new URL(url);
    origins.add(`https://${host}`);
    origins.add(`wss://${host}`);
  }
  return [...origins];
}
