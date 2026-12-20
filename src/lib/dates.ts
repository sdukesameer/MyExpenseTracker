/* ---------------------------------------------------------------------------
   Dates

   Expense dates are plain DATE ('YYYY-MM-DD') values meaning "a calendar day in
   India", independent of the device's clock. Every calculation here works on
   those strings. Never build a Date from a stored date and read local getters
   off it: that shifts the day for anyone outside IST, and the old "add +05:30
   then read local getters" trick double-shifted for anyone inside it — which
   is what rolled the 1.0 dashboard into next month at 18:30 on the 31st.
   --------------------------------------------------------------------------- */

export const APP_TIMEZONE = 'Asia/Kolkata'

export const pad2 = (n: number) => String(n).padStart(2, '0')

let tzFormatter: Intl.DateTimeFormat | null | false = null
function formatter() {
  if (tzFormatter === null) {
    try {
      tzFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: APP_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
      tzFormatter.formatToParts(new Date())
    } catch {
      tzFormatter = false
    }
  }
  return tzFormatter
}

/** The calendar date in IST for an instant, as 'YYYY-MM-DD'. */
export function toAppDateISO(when: Date = new Date()): string {
  const f = formatter()
  if (f) {
    const parts = f.formatToParts(when)
    const pick = (t: string) => parts.find((p) => p.type === t)?.value
    const y = pick('year'), m = pick('month'), d = pick('day')
    if (y && m && d) return `${y}-${m}-${d}`
  }
  return new Date(when.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10)
}

export const todayISO = () => toAppDateISO(new Date())

export interface DateParts { year: number; month: number; day: number }

export function splitISO(iso: unknown): DateParts | null {
  if (typeof iso !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? { year: +m[1], month: +m[2], day: +m[3] } : null
}

export const todayParts = () => splitISO(todayISO())!

/** The current hour (0-23) in IST. */
export function istHour(when: Date = new Date()): number {
  try {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone: APP_TIMEZONE, hour: '2-digit', hourCycle: 'h23' }).format(when))
  } catch {
    return new Date(when.getTime() + 5.5 * 3600 * 1000).getUTCHours()
  }
}

export const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()

export function monthBounds(year: number, month: number) {
  return { first: `${year}-${pad2(month)}-01`, last: `${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}` }
}

export interface YearMonth { year: number; month: number }

export const previousMonth = ({ year, month }: YearMonth): YearMonth => (month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 })
export const nextMonth = ({ year, month }: YearMonth): YearMonth => (month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 })
export const shiftMonth = (ym: YearMonth, by: number): YearMonth => {
  const idx = ym.year * 12 + (ym.month - 1) + by
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 }
}
export const monthKey = ({ year, month }: YearMonth) => `${year}-${pad2(month)}`
export const compareYM = (a: YearMonth, b: YearMonth) => a.year * 12 + a.month - (b.year * 12 + b.month)
export const currentYM = (): YearMonth => {
  const { year, month } = todayParts()
  return { year, month }
}

export function addDaysISO(iso: string, days: number): string {
  const p = splitISO(iso)
  if (!p) return iso
  return new Date(Date.UTC(p.year, p.month - 1, p.day + days)).toISOString().slice(0, 10)
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  const pa = splitISO(a), pb = splitISO(b)
  if (!pa || !pb) return 0
  return Math.round((Date.UTC(pb.year, pb.month - 1, pb.day) - Date.UTC(pa.year, pa.month - 1, pa.day)) / 86_400_000)
}

/** 0 = Sunday … 6 = Saturday, for a calendar date. */
export function weekdayOf(iso: string): number {
  const p = splitISO(iso)
  return p ? new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() : 0
}

export const withinRange = (iso: unknown, first: string, last: string) => typeof iso === 'string' && iso >= first && iso <= last

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const monthLabel = ({ year, month }: YearMonth, short = false) => {
  const name = MONTH_NAMES[month - 1] ?? ''
  return `${short ? name.slice(0, 3) : name} ${year}`
}

/** '2026-08-05' → '5 Aug 2026' (or '5 Aug' with short). */
export function formatDate(iso: string, opts: { short?: boolean } = {}): string {
  const p = splitISO(iso)
  if (!p) return String(iso ?? '')
  const mon = MONTH_NAMES[p.month - 1].slice(0, 3)
  return opts.short ? `${p.day} ${mon}` : `${p.day} ${mon} ${p.year}`
}

/** 'Today', 'Yesterday', 'Mon, 5 Aug', or '5 Aug 2025' for another year. */
export function relativeDay(iso: string, today = todayISO()): string {
  const diff = daysBetween(iso, today)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  if (diff === -1) return 'Tomorrow'
  const p = splitISO(iso)
  const t = splitISO(today)
  if (!p || !t) return iso
  if (diff > 1 && diff < 7) return `${WEEKDAYS[weekdayOf(iso)]}, ${formatDate(iso, { short: true })}`
  return p.year === t.year ? `${WEEKDAYS[weekdayOf(iso)]}, ${formatDate(iso, { short: true })}` : formatDate(iso)
}
