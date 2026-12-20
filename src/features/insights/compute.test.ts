import { describe, expect, it } from 'vitest'
import type { Expense } from '@/lib/types'
import { crossedAlerts, elapsedDays, filterRange, heatLevel, monthInsights, monthlyTrend, presetRange, velocity, weekdayPattern, earliestMonth } from './compute'

let id = 1
const e = (date: string, amount: number, type = 'Food', billed = false, note = 'x'): Expense => ({ id: id++, date, amount, type, billed, note })

const data = [
  e('2026-07-05', 100),
  e('2026-07-31', 300, 'Rent'),
  e('2026-08-01', 50),
  e('2026-08-15', 150, 'Travel', true, 'cab'),
  e('2026-08-31', 200, 'Food', false, 'dinner'),
]

describe('monthInsights', () => {
  it('counts a finished month as all of its days', () => {
    const m = monthInsights(data, { year: 2026, month: 8 }, { year: 2026, month: 9 }, 10)
    expect(m.total).toBe(400)
    expect(m.dailyAverage).toBeCloseTo(400 / 31)
    expect(m.projected).toBe(400)
    expect(m.previousTotal).toBe(400)
    expect(m.change).toBe(0)
    expect(m.highest?.amount).toBe(200)
    expect(m.lowest?.amount).toBe(50)
  })

  it('projects the current month from the days gone', () => {
    const m = monthInsights(data, { year: 2026, month: 8 }, { year: 2026, month: 8 }, 15)
    expect(m.dailyAverage).toBeCloseTo(400 / 15)
    expect(m.projected).toBeCloseTo((400 / 15) * 31)
    expect(m.cumulative[14]).toBe(200)
    expect(m.cumulative[15]).toBeNull()
  })

  it('keeps the 31st of the month in that month (no timezone drift)', () => {
    const m = monthInsights(data, { year: 2026, month: 8 }, { year: 2026, month: 8 }, 31)
    expect(m.daily[30]).toBe(200)
  })

  it('groups notes and types', () => {
    const m = monthInsights(data, { year: 2026, month: 8 })
    expect(m.byType[0]).toMatchObject({ type: 'Food', amount: 250, count: 2 })
    expect(m.topNotes[0].note).toBe('dinner')
  })
})

describe('trend, velocity, weekdays', () => {
  it('monthlyTrend splits billed and unbilled', () => {
    const t = monthlyTrend(data, { year: 2026, month: 8 }, 3)
    expect(t.map((x) => x.total)).toEqual([0, 400, 400])
    expect(t[2].billed).toBe(150)
  })
  it('velocity cuts every month at the same day', () => {
    const v = velocity(data, { year: 2026, month: 8 }, 10)
    expect(v[5].total).toBe(50)
    expect(v[4].total).toBe(100)
  })
  it('weekday averages divide by how many of that weekday were in range', () => {
    const w = weekdayPattern([e('2026-08-03', 70)], '2026-08-01', '2026-08-31') // a Monday
    expect(w[1].total).toBe(70)
    expect(w[1].average).toBeCloseTo(70 / 5)
  })
  it('elapsedDays', () => {
    expect(elapsedDays({ year: 2026, month: 2 }, { year: 2026, month: 8 }, 3)).toBe(28)
    expect(elapsedDays({ year: 2026, month: 9 }, { year: 2026, month: 8 }, 3)).toBe(0)
  })
  it('earliestMonth', () => expect(earliestMonth(data)).toEqual({ year: 2026, month: 7 }))
})

describe('ranges', () => {
  it('presets', () => {
    expect(presetRange('last-month', '2026-03-10')).toEqual({ start: '2026-02-01', end: '2026-02-28' })
    expect(presetRange('last-30', '2026-03-10')).toEqual({ start: '2026-02-09', end: '2026-03-10' })
    expect(presetRange('all')).toEqual({ start: '', end: '' })
  })
  it('filters by type and billing', () => {
    expect(filterRange(data, { start: '2026-08-01', end: '', types: [], billing: 'billed' })).toHaveLength(1)
    expect(filterRange(data, { start: '', end: '', types: ['Rent'], billing: 'all' })).toHaveLength(1)
  })
})

describe('crossedAlerts', () => {
  const rules = [
    { scope: 'total' as const, percent: 50 },
    { scope: 'total' as const, percent: 90 },
    { scope: 'billed' as const, percent: 100 },
  ]
  const scopes = { total: { spent: 950, budget: 1000 }, billed: { spent: 200, budget: 100 }, unbilled: { spent: 750, budget: 900 } }

  it('fires every crossed level but announces only the highest per scope', () => {
    const r = crossedAlerts(rules, scopes, new Set(), true)
    expect(r.fired).toEqual(['total:50', 'total:90', 'billed:100'])
    expect(r.announce.map((a) => `${a.scope}:${a.rule.percent}`)).toEqual(['total:90', 'billed:100'])
  })
  it('never repeats a level already fired', () => {
    const r = crossedAlerts(rules, scopes, new Set(['total:50', 'total:90']), true)
    expect(r.fired).toEqual(['billed:100'])
  })
  it('ignores billed/unbilled levels in simple mode and scopes with no budget', () => {
    const r = crossedAlerts(rules, { ...scopes, total: { spent: 5, budget: 0 } }, new Set(), false)
    expect(r.fired).toEqual([])
  })
})

it('heatLevel uses a square-root scale', () => {
  expect(heatLevel(25, 100)).toBeCloseTo(0.5)
  expect(heatLevel(0, 100)).toBe(0)
})
