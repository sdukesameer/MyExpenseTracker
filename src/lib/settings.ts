import type { AlertRule, Settings } from './types'

export const DEFAULT_ALERT_RULES: AlertRule[] = [
  { scope: 'total', percent: 90 },
  { scope: 'total', percent: 100 },
  { scope: 'billed', percent: 100 },
  { scope: 'unbilled', percent: 100 },
]
export const MAX_ALERT_RULES = 12

export const DEFAULT_SETTINGS: Settings = {
  trackBilling: true,
  defaultBilled: false,
  budgetAlerts: true,
  alertRules: DEFAULT_ALERT_RULES,
  typeIcons: {},
  typeColors: {},
  categoryBudgets: {},
  notify: { daily: false, pending: true, hour: 21, budget: true, recurring: true, weekly: false },
  shopNames: {},
  photo: '',
  ignoredRecurring: [],
}

/** Merge whatever is stored (1.x rows included) over the defaults, defensively. */
export function normalizeSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>
  const obj = <T extends object>(v: unknown, d: T): T => (v && typeof v === 'object' && !Array.isArray(v) ? (v as T) : d)
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    trackBilling: s.trackBilling !== false,
    defaultBilled: Boolean(s.defaultBilled),
    budgetAlerts: s.budgetAlerts !== false,
    alertRules: alertRules(s.alertRules),
    typeIcons: obj(s.typeIcons, {}),
    typeColors: obj(s.typeColors, {}),
    categoryBudgets: obj(s.categoryBudgets, {}),
    notify: { ...DEFAULT_SETTINGS.notify, ...obj(s.notify, {}) },
    shopNames: obj(s.shopNames, {}),
    photo: typeof s.photo === 'string' && s.photo.startsWith('data:image/jpeg;base64,') ? s.photo : '',
    ignoredRecurring: Array.isArray(s.ignoredRecurring) ? s.ignoredRecurring.map(String) : [],
  }
}

export function alertRules(rules: unknown): AlertRule[] {
  const list = Array.isArray(rules) ? rules : DEFAULT_ALERT_RULES
  const seen = new Set<string>()
  return list
    .filter((r): r is AlertRule => !!r && ['total', 'billed', 'unbilled'].includes(r.scope) && Number(r.percent) > 0)
    .map((r) => ({ scope: r.scope, percent: Math.round(Number(r.percent)) }))
    .filter((r) => {
      const k = `${r.scope}:${r.percent}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .sort((a, b) => a.scope.localeCompare(b.scope) || a.percent - b.percent)
}

const localKey = (userId: string) => `et:settings:${userId}`

export function readLocalSettings(userId: string): Partial<Settings> {
  try {
    const raw = localStorage.getItem(localKey(userId))
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export function writeLocalSettings(userId: string, settings: Settings) {
  try {
    localStorage.setItem(localKey(userId), JSON.stringify(settings))
  } catch {
    /* private mode */
  }
}

/* Device-only preferences: never synced, because they describe this screen. */
export type ThemePref = 'system' | 'light' | 'dark'

export function readDevicePref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`et:device:${key}`)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}
export function writeDevicePref(key: string, value: unknown) {
  try {
    localStorage.setItem(`et:device:${key}`, JSON.stringify(value))
  } catch {
    /* private mode */
  }
}
