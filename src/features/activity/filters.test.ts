import { describe, expect, it } from 'vitest'
import { applyFilters, filtersFromParams, filtersToParams, groupByDay, rangeOf, summarize, DEFAULT_FILTERS, type Filters } from './filters'
import type { Expense } from '@/lib/types'

const e = (id: number, date: string, amount: number, type = 'Food', note = 'lunch', billed = false): Expense => ({ id, date, amount, type, note, billed })
const LIST = [e(1, '2026-08-31', 450, 'Food', 'Swiggy dinner'), e(2, '2026-08-31', 120, 'Travel', 'Uber', true), e(3, '2026-08-02', 18000, 'Rent', 'House rent'), e(4, '2026-07-15', 300, 'Food', 'Lunch')]
const f = (patch: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...patch })

describe('rangeOf', () => {
  it('covers whole calendar months and rolling windows', () => {
    expect(rangeOf(f({ preset: 'month' }), '2026-08-31')).toEqual({ from: '2026-08-01', to: '2026-08-31' })
    expect(rangeOf(f({ preset: 'last-month' }), '2026-01-10')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(rangeOf(f({ preset: '30d' }), '2026-03-01')).toEqual({ from: '2026-01-31', to: '2026-03-01' })
    expect(rangeOf(f({ preset: '3m' }), '2026-02-14')).toEqual({ from: '2025-12-01', to: '2026-02-14' })
    expect(rangeOf(f({ preset: 'all' }))).toEqual({ from: null, to: null })
    expect(rangeOf(f({ preset: 'custom', from: '2026-01-01', to: 'nope' }))).toEqual({ from: '2026-01-01', to: null })
  })
})

describe('applyFilters', () => {
  const opts = { trackBilling: true, today: '2026-08-31' }
  it('filters by month, type, billing and text', () => {
    expect(applyFilters(LIST, f({}), opts).map((x) => x.id)).toEqual([1, 2, 3])
    expect(applyFilters(LIST, f({ preset: 'all', types: ['Food'] }), opts).map((x) => x.id)).toEqual([1, 4])
    expect(applyFilters(LIST, f({ billing: 'billed' }), opts).map((x) => x.id)).toEqual([2])
    expect(applyFilters(LIST, f({ preset: 'all', q: 'swig' }), opts).map((x) => x.id)).toEqual([1])
    expect(applyFilters(LIST, f({ preset: 'all', q: '18000' }), opts).map((x) => x.id)).toEqual([3])
    expect(applyFilters(LIST, f({ preset: 'all', q: '15 jul' }), opts).map((x) => x.id)).toEqual([4])
  })
  it('ignores the billing filter in simple mode', () => {
    expect(applyFilters(LIST, f({ billing: 'billed' }), { ...opts, trackBilling: false })).toHaveLength(3)
  })
})

describe('grouping and totals', () => {
  it('groups consecutive days', () => {
    const g = groupByDay(LIST)
    expect(g.map((d) => [d.date, d.total])).toEqual([['2026-08-31', 570], ['2026-08-02', 18000], ['2026-07-15', 300]])
    expect(summarize(LIST.slice(0, 2))).toEqual({ total: 570, count: 2, average: 285 })
  })
})

describe('URL round trip', () => {
  it('keeps every filter', () => {
    const x = f({ preset: 'custom', from: '2026-01-01', to: '2026-02-01', types: ['Food', 'Rent'], billing: 'unbilled', q: 'dinner' })
    expect(filtersFromParams(filtersToParams(x))).toEqual(x)
    expect(filtersToParams(DEFAULT_FILTERS).toString()).toBe('')
    expect(filtersFromParams(new URLSearchParams('range=bogus&billing=x'))).toEqual(DEFAULT_FILTERS)
  })
})
