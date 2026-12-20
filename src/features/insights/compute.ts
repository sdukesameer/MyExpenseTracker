/* ---------------------------------------------------------------------------
   Insights and budget maths — pure functions over the expense list.

   Every date here is a 'YYYY-MM-DD' string in IST (see src/lib/dates.ts); no
   Date objects are built from stored dates, so nothing shifts by a day for a
   device outside India.
   --------------------------------------------------------------------------- */

import {
  addDaysISO,
  compareYM,
  currentYM,
  daysInMonth,
  monthBounds,
  pad2,
  previousMonth,
  shiftMonth,
  splitISO,
  todayISO,
  todayParts,
  weekdayOf,
  withinRange,
  type YearMonth,
} from '@/lib/dates'
import type { AlertRule, AlertScope, Expense } from '@/lib/types'

export const sum = (list: Expense[]) => list.reduce((a, e) => a + (Number(e.amount) || 0), 0)

export function inMonth(expenses: Expense[], ym: YearMonth) {
  const { first, last } = monthBounds(ym.year, ym.month)
  return expenses.filter((e) => withinRange(e.date, first, last))
}

/** Days of the month that have passed: all of them for a finished month, none for a future one. */
export function elapsedDays(ym: YearMonth, now: YearMonth = currentYM(), today = todayParts().day) {
  const cmp = compareYM(ym, now)
  if (cmp < 0) return daysInMonth(ym.year, ym.month)
  if (cmp > 0) return 0
  return today
}

export interface MonthInsights {
  ym: YearMonth
  isCurrent: boolean
  total: number
  previousTotal: number
  /** % change against the whole previous month (as 1.x did). */
  change: number | null
  count: number
  dailyAverage: number
  projected: number
  avgPerTxn: number
  highest: Expense | null
  lowest: Expense | null
  byType: { type: string; amount: number; count: number }[]
  /** Day of month (1..n) → total. */
  daily: number[]
  /** Running total by day, null past today in the current month. */
  cumulative: (number | null)[]
  previousCumulative: number[]
  topNotes: { note: string; amount: number; count: number; type: string }[]
  biggest: Expense[]
}

export function monthInsights(all: Expense[], ym: YearMonth, now: YearMonth = currentYM(), today = todayParts().day): MonthInsights {
  const list = inMonth(all, ym)
  const prev = previousMonth(ym)
  const prevList = inMonth(all, prev)
  const total = sum(list)
  const previousTotal = sum(prevList)
  const days = daysInMonth(ym.year, ym.month)
  const elapsed = elapsedDays(ym, now, today)
  const isCurrent = compareYM(ym, now) === 0

  const types = new Map<string, { amount: number; count: number }>()
  const daily = new Array(days).fill(0)
  const notes = new Map<string, { note: string; amount: number; count: number; type: string }>()
  for (const e of list) {
    const t = types.get(e.type) ?? { amount: 0, count: 0 }
    t.amount += e.amount
    t.count++
    types.set(e.type, t)
    const d = splitISO(e.date)!.day
    daily[d - 1] += e.amount
    const key = (e.note || e.type).trim().toLowerCase()
    const n = notes.get(key) ?? { note: (e.note || e.type).trim(), amount: 0, count: 0, type: e.type }
    n.amount += e.amount
    n.count++
    notes.set(key, n)
  }

  const prevDays = daysInMonth(prev.year, prev.month)
  const prevDaily = new Array(prevDays).fill(0)
  for (const e of prevList) prevDaily[splitISO(e.date)!.day - 1] += e.amount

  let run = 0
  const cumulative = daily.map((v, i) => {
    run += v
    return i < elapsed ? run : null
  })
  run = 0
  const previousCumulative = prevDaily.map((v) => (run += v))

  const dailyAverage = elapsed ? total / elapsed : 0
  return {
    ym,
    isCurrent,
    total,
    previousTotal,
    change: previousTotal > 0 ? ((total - previousTotal) / previousTotal) * 100 : null,
    count: list.length,
    dailyAverage,
    projected: isCurrent ? dailyAverage * days : total,
    avgPerTxn: list.length ? total / list.length : 0,
    highest: list.reduce<Expense | null>((m, e) => (!m || e.amount > m.amount ? e : m), null),
    lowest: list.reduce<Expense | null>((m, e) => (!m || e.amount < m.amount ? e : m), null),
    byType: [...types.entries()].map(([type, v]) => ({ type, ...v })).sort((a, b) => b.amount - a.amount),
    daily,
    cumulative,
    previousCumulative,
    topNotes: [...notes.values()].sort((a, b) => b.amount - a.amount).slice(0, 8),
    biggest: [...list].sort((a, b) => b.amount - a.amount).slice(0, 5),
  }
}

/** Totals for `count` months ending at `end`, oldest first. */
export function monthlyTrend(all: Expense[], end: YearMonth, count = 12) {
  const map = new Map<string, { billed: number; unbilled: number }>()
  for (const e of all) {
    const key = e.date.slice(0, 7)
    const m = map.get(key) ?? { billed: 0, unbilled: 0 }
    if (e.billed) m.billed += e.amount
    else m.unbilled += e.amount
    map.set(key, m)
  }
  return Array.from({ length: count }, (_, i) => {
    const ym = shiftMonth(end, i - count + 1)
    const m = map.get(`${ym.year}-${pad2(ym.month)}`) ?? { billed: 0, unbilled: 0 }
    return { ym, billed: m.billed, unbilled: m.unbilled, total: m.billed + m.unbilled }
  })
}

/** Spend on each weekday (Sun..Sat) in a list, as totals and per-occurrence averages. */
export function weekdayPattern(list: Expense[], first: string, last: string) {
  const totals = new Array(7).fill(0)
  const occurrences = new Array(7).fill(0)
  if (first && last && first <= last) {
    for (let d = first, guard = 0; d <= last && guard < 4000; d = addDaysISO(d, 1), guard++) occurrences[weekdayOf(d)]++
  }
  for (const e of list) totals[weekdayOf(e.date)] += e.amount
  return totals.map((t, i) => ({ day: i, total: t, average: occurrences[i] ? t / occurrences[i] : 0 }))
}

/** Same-day-of-month spend for the last six months: "am I faster than usual?" (1.x velocity). */
export function velocity(all: Expense[], now: YearMonth = currentYM(), day = todayParts().day) {
  return Array.from({ length: 6 }, (_, i) => {
    const ym = shiftMonth(now, i - 5)
    const cutoff = `${ym.year}-${pad2(ym.month)}-${pad2(Math.min(day, daysInMonth(ym.year, ym.month)))}`
    const first = `${ym.year}-${pad2(ym.month)}-01`
    return { ym, total: sum(all.filter((e) => withinRange(e.date, first, cutoff))) }
  })
}

export function earliestMonth(all: Expense[]): YearMonth | null {
  let min: string | null = null
  for (const e of all) if (!min || e.date < min) min = e.date
  const p = splitISO(min)
  return p ? { year: p.year, month: p.month } : null
}

/* ----------------------------- custom ranges ----------------------------- */

export type RangePreset = 'this-month' | 'last-month' | 'last-30' | 'last-90' | 'this-year' | 'all' | 'custom'

export function presetRange(preset: RangePreset, today = todayISO()): { start: string; end: string } {
  const p = splitISO(today)!
  if (preset === 'this-month') return { start: monthBounds(p.year, p.month).first, end: today }
  if (preset === 'last-month') {
    const prev = previousMonth({ year: p.year, month: p.month })
    const b = monthBounds(prev.year, prev.month)
    return { start: b.first, end: b.last }
  }
  if (preset === 'last-30') return { start: addDaysISO(today, -29), end: today }
  if (preset === 'last-90') return { start: addDaysISO(today, -89), end: today }
  if (preset === 'this-year') return { start: `${p.year}-01-01`, end: today }
  return { start: '', end: '' }
}

export function filterRange(all: Expense[], f: { start: string; end: string; types: string[]; billing: 'all' | 'billed' | 'unbilled' }) {
  return all.filter(
    (e) =>
      (!f.start || e.date >= f.start) &&
      (!f.end || e.date <= f.end) &&
      (!f.types.length || f.types.includes(e.type)) &&
      (f.billing === 'all' || (f.billing === 'billed') === e.billed),
  )
}

export function totalsByType(list: Expense[]) {
  const m = new Map<string, { amount: number; count: number }>()
  for (const e of list) {
    const t = m.get(e.type) ?? { amount: 0, count: 0 }
    t.amount += e.amount
    t.count++
    m.set(e.type, t)
  }
  return [...m.entries()].map(([type, v]) => ({ type, ...v })).sort((a, b) => b.amount - a.amount)
}

/** Running total by date across a range (one point per day that has spending). */
export function cumulativeByDate(list: Expense[]) {
  const byDay = new Map<string, number>()
  for (const e of list) byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.amount)
  let run = 0
  return [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, v]) => ({ date, value: (run += v) }))
}

/* ----------------------------- budget alerts ----------------------------- */

export interface ScopeUsage {
  spent: number
  budget: number
}

/**
 * The alert levels newly crossed. Every crossed, not-yet-fired level is
 * returned in `fired` (so it is never fired again this month), but only the
 * highest per scope is announced: one big expense must not set off 50/75/90 at once.
 */
export function crossedAlerts(
  rules: AlertRule[],
  scopes: Record<AlertScope, ScopeUsage>,
  already: Set<string>,
  trackBilling: boolean,
): { fired: string[]; announce: { scope: AlertScope; rule: AlertRule; usage: ScopeUsage; percent: number }[] } {
  const fired: string[] = []
  const highest = new Map<AlertScope, AlertRule>()
  for (const rule of rules) {
    if (rule.scope !== 'total' && !trackBilling) continue
    const s = scopes[rule.scope]
    if (!s || s.budget <= 0) continue
    const percent = (s.spent / s.budget) * 100
    if (percent < rule.percent) continue
    const key = `${rule.scope}:${rule.percent}`
    if (already.has(key)) continue
    fired.push(key)
    const h = highest.get(rule.scope)
    if (!h || rule.percent > h.percent) highest.set(rule.scope, rule)
  }
  const announce = (['total', 'billed', 'unbilled'] as AlertScope[])
    .filter((s) => highest.has(s))
    .map((scope) => ({ scope, rule: highest.get(scope)!, usage: scopes[scope], percent: (scopes[scope].spent / scopes[scope].budget) * 100 }))
  return { fired, announce }
}

/** 0 → nothing, 1 → the darkest cell; square-root so one rent day doesn't flatten the rest. */
export function heatLevel(value: number, max: number) {
  if (value <= 0 || max <= 0) return 0
  return Math.sqrt(value) / Math.sqrt(max)
}
