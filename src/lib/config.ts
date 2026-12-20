/** Public runtime settings, compiled in from scripts/app-config.mjs. */
export const config = __APP_CONFIG__
export const APP_VERSION = __APP_VERSION__

/** The browser normally goes through the proxy; the functions talk to Supabase directly. */
export const SUPABASE_BROWSER_URL = config.SUPABASE_PROXY_URL || config.SUPABASE_URL

export const MAX_AMOUNT = 1_000_000
export const MAX_NOTE_LENGTH = 500
export const DEMO_ACCOUNT = { email: 'test.expenses@yopmail.com', password: '123456' }
export const DEFAULT_TYPES = ['Food', 'Transportation', 'Entertainment', 'Utilities', 'Shopping', 'Healthcare', 'Education', 'Other']
