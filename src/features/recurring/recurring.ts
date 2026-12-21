import { addDaysISO, daysInMonth, nextMonth, pad2, splitISO, type DateParts } from '@/lib/dates'
import type { Expense, RecurringRule } from '@/lib/types'

export const RECURRING_SQL = `CREATE TABLE IF NOT EXISTS recurring_expenses (
    id               BIGSERIAL PRIMARY KEY,
    user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    amount           DECIMAL(10,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000),
    type             TEXT NOT NULL,
    note             TEXT NOT NULL,
    billed           BOOLEAN NOT NULL DEFAULT FALSE,
    day_of_month     SMALLINT NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
    active           BOOLEAN NOT NULL DEFAULT TRUE,
    last_added_year  INTEGER,
    last_added_month SMALLINT,
    created_at       TIMESTAMPTZ DEFAULT NOW(),
    updated_at       TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE recurring_expenses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage own recurring expenses"
    ON recurring_expenses FOR ALL USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_recurring_user
    ON recurring_expenses(user_id, active);`

/** The day a rule lands on in a month: day 31 is the 30th in June, the 28th/29th in February. */
export function recurringDay(rule: Pick<RecurringRule, 'day_of_month'>, year: number, month: number): number {
  return Math.min(Math.max(1, Number(rule.day_of_month) || 1), daysInMonth(year, month))
}

export function recurringDateFor(rule: Pick<RecurringRule, 'day_of_month'>, year: number, month: number): string {
  return `${year}-${pad2(month)}-${pad2(recurringDay(rule, year, month))}`
}

export const handledThisMonth = (rule: RecurringRule, year: number, month: number) =>
  Number(rule.last_added_year) === year && Number(rule.last_added_month) === month

/** Active rules whose day has come this month and that have not been added or skipped yet. */
export function dueRules(rules: RecurringRule[], today: DateParts): RecurringRule[] {
  return rules.filter((r) => r.active && !handledThisMonth(r, today.year, today.month) && today.day >= recurringDay(r, today.year, today.month))
}

/** Active, unhandled rules still to come later this month. */
export function upcomingRules(rules: RecurringRule[], today: DateParts): RecurringRule[] {
  return rules.filter((r) => r.active && !handledThisMonth(r, today.year, today.month) && today.day < recurringDay(r, today.year, today.month))
}

export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

export interface Upcoming {
  rule: RecurringRule
  date: string
  days: number
}

/** Active rules falling after today and within `within` days, soonest first, across the month's end. */
export function comingUp(rules: RecurringRule[], todayIso: string, within = 10): Upcoming[] {
  const today = splitISO(todayIso)!
  const next = nextMonth(today)
  const until = addDaysISO(todayIso, within)
  const out: Upcoming[] = []
  for (const rule of rules) {
    if (!rule.active) continue
    for (const m of [today, next]) {
      const date = recurringDateFor(rule, m.year, m.month)
      if (date <= todayIso || date > until || handledThisMonth(rule, m.year, m.month)) continue
      out.push({ rule, date, days: Math.round((Date.parse(date) - Date.parse(todayIso)) / 86400e3) })
      break
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

export interface RecurringSuggestion {
  key: string
  note: string
  type: string
  amount: number
  billed: boolean
  day: number
  /** How many months in a row it has shown up. */
  months: number
  /** When it was last logged. */
  last: string
}

const noteKey = (note: string | null) =>
  String(note ?? '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const MIN_MONTHS = 3
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]

/**
 * Expenses that behave like a subscription but have no rule: the same note
 * exactly once a month, three months running up to now, for about the same
 * amount on about the same day. Strict on purpose — a wrong suggestion is a
 * nag, a missed one costs nothing.
 */
export function suggestRecurring(expenses: Expense[], rules: RecurringRule[], ignored: string[], todayIso: string): RecurringSuggestion[] {
  const covered = new Set(rules.map((r) => noteKey(r.note)))
  const skip = new Set(ignored)
  const monthsAgo = (iso: string) => {
    const a = splitISO(todayIso)!, b = splitISO(iso)!
    return a.year * 12 + a.month - (b.year * 12 + b.month)
  }
  const groups = new Map<string, Expense[]>()
  for (const e of expenses) {
    const key = noteKey(e.note)
    const age = monthsAgo(e.date)
    if (key.length < 3 || e.pending || age < 0 || age > 6 || covered.has(key) || skip.has(key)) continue
    groups.set(key, [...(groups.get(key) ?? []), e])
  }
  const out: RecurringSuggestion[] = []
  for (const [key, list] of groups) {
    const byAge = new Map<number, Expense[]>()
    for (const e of list) byAge.set(monthsAgo(e.date), [...(byAge.get(monthsAgo(e.date)) ?? []), e])
    // Not logged yet this month is fine: its day may still be to come.
    const start = byAge.has(0) ? 0 : 1
    const run: Expense[] = []
    for (let age = start; byAge.get(age)?.length === 1; age++) run.push(byAge.get(age)![0])
    if (run.length < MIN_MONTHS || byAge.has(start + run.length)) continue
    const amount = median(run.map((e) => e.amount))
    if (run.some((e) => Math.abs(e.amount - amount) > amount * 0.15)) continue
    const days = run.map((e) => splitISO(e.date)!.day)
    if (Math.max(...days) - Math.min(...days) > 5) continue
    const latest = run[0]
    out.push({ key, note: latest.note ?? '', type: latest.type, amount: latest.amount, billed: latest.billed, day: median(days), months: run.length, last: latest.date })
  }
  return out.sort((a, b) => b.amount - a.amount)
}
