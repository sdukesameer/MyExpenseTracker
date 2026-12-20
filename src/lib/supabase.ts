import { createClient } from '@supabase/supabase-js'
import { config, SUPABASE_BROWSER_URL } from './config'

// The storage key is derived from the URL's host, so keeping the same proxy URL
// as the 1.x app keeps everybody signed in across the upgrade.
export const supabase = createClient(SUPABASE_BROWSER_URL, config.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

/** Origins a link in a Supabase email may legitimately point at. */
export function trustedOrigins(): Set<string> {
  const out = new Set([window.location.origin])
  for (const base of [config.SUPABASE_URL, config.SUPABASE_PROXY_URL]) {
    try {
      if (base) out.add(new URL(base).origin)
    } catch {
      /* a bad config value */
    }
  }
  return out
}

/** A thrown or returned error that means "no network", not "refused". */
export function isOfflineError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  const message = String((error as { message?: string })?.message ?? error ?? '').toLowerCase()
  return ['failed to fetch', 'networkerror', 'network request failed', 'load failed', 'err_internet_disconnected'].some((s) =>
    message.includes(s),
  )
}

export function errorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (!error) return fallback
  if (typeof error === 'string') return error
  const m = (error as { message?: string }).message
  return m || fallback
}
