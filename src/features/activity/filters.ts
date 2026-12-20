/* What the Activity page shows: a date range, types, billing, and text —
   all pure, and all round-tripped through the URL so a reload or Back keeps them. */

import { addDaysISO, formatDate, monthBounds, previousMonth, splitISO, todayISO } from '@/lib/dates'
import type { Expense } from '@/lib/types'

export type RangePreset = 'month' | 'last-month' | '30d' | '3m' | 'year' | 'all' | 'custom'
export type BillingFilter = 'all' | 'billed' | 'unbilled'

export const PRESETS: { value: RangePreset; label: string }[] = [
  { value: 'month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: '30d', label: '30 days' },
  { value: '3m', label: '3 months' },
  { value: 'year', label: 'This year' },
  { value: 'all', label: 'All' },
  { value: 'custom', label: 'Custom' },
]

export interface Filters {
  preset: RangePreset
  from: string
  to: string
  types: string[]
  billing: BillingFilter
  q: string
}

export const DEFAULT_FILTERS: Filters = { preset: 'month', from: '', to: '', types: [], billing: 'all', q: '' }

/** The inclusive date range a filter covers; null bounds mean open-ended. */
export function rangeOf(f: Pick<Filters, 'preset' | 'from' | 'to'>, today = todayISO()): { from: string | null; to: string | null } {
  const t = splitISO(today)!
  switch (f.preset) {
    case 'month': {
      const b = monthBounds(t.year, t.month)
      return { from: b.first, to: b.last }
    }
    case 'last-month': {
      const p = previousMonth({ year: t.year, month: t.month })
      const b = monthBounds(p.year, p.month)
      return { from: b.first, to: b.last }
    }
    case '30d':
      return { from: addDaysISO(today, -29), to: today }
    case '3m': {
      let ym = { year: t.year, month: t.month }
      ym = previousMonth(previousMonth(ym))
      return { from: monthBounds(ym.year, ym.month).first, to: today }
    }
    case 'year':
      return { from: `${t.year}-01-01`, to: `${t.year}-12-31` }
    case 'all':
      return { from: null, to: null }
    case 'custom':
      return { from: splitISO(f.from) ? f.from : null, to: splitISO(f.to) ? f.to : null }
  }
}

export function matchesQuery(e: Expense, q: string): boolean {
  const term = q.trim().toLowerCase()
  if (!term) return true
  return (
    (e.note ?? '').toLowerCase().includes(term) ||
    e.type.toLowerCase().includes(term) ||
    String(e.amount).includes(term.replace(/[₹,\s]/g, '') || '\u0000') ||
    formatDate(e.date).toLowerCase().includes(term) ||
    e.date.includes(term)
  )
}

export function applyFilters(list: Expense[], f: Filters, opts: { trackBilling: boolean; today?: string }): Expense[] {
  const { from, to } = rangeOf(f, opts.today)
  const types = f.types.length ? new Set(f.types) : null
  return list.filter(
    (e) =>
      (!from || e.date >= from) &&
      (!to || e.date <= to) &&
      (!types || types.has(e.type)) &&
      (!opts.trackBilling || f.billing === 'all' || (f.billing === 'billed') === !!e.billed) &&
      matchesQuery(e, f.q),
  )
}

export interface DayGroup {
  date: string
  total: number
  rows: Expense[]
}

/** Consecutive rows of a date-sorted list, grouped by day. */
export function groupByDay(list: Expense[]): DayGroup[] {
  const out: DayGroup[] = []
  for (const e of list) {
    const g = out[out.length - 1]
    if (g && g.date === e.date) {
      g.rows.push(e)
      g.total += e.amount
    } else out.push({ date: e.date, total: e.amount, rows: [e] })
  }
  return out
}

export function summarize(list: Expense[]) {
  const total = list.reduce((s, e) => s + e.amount, 0)
  return { total, count: list.length, average: list.length ? total / list.length : 0 }
}

const PRESET_VALUES = new Set(PRESETS.map((p) => p.value))

export function filtersFromParams(p: URLSearchParams): Filters {
  const preset = p.get('range') as RangePreset
  const billing = p.get('billing') as BillingFilter
  return {
    preset: PRESET_VALUES.has(preset) ? preset : DEFAULT_FILTERS.preset,
    from: p.get('from') ?? '',
    to: p.get('to') ?? '',
    types: p.getAll('type').filter(Boolean),
    billing: billing === 'billed' || billing === 'unbilled' ? billing : 'all',
    q: p.get('q') ?? '',
  }
}

export function filtersToParams(f: Filters): URLSearchParams {
  const p = new URLSearchParams()
  if (f.preset !== DEFAULT_FILTERS.preset) p.set('range', f.preset)
  if (f.preset === 'custom') {
    if (f.from) p.set('from', f.from)
    if (f.to) p.set('to', f.to)
  }
  for (const t of f.types) p.append('type', t)
  if (f.billing !== 'all') p.set('billing', f.billing)
  if (f.q) p.set('q', f.q)
  return p
}
