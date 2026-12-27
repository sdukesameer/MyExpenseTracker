import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDaysISO, daysBetween, monthBounds, relativeDay, shiftMonth, splitISO, toAppDateISO, todayISO, weekdayOf } from './dates'
import { money, moneyCompact, moneyShort } from './money'
import { alertRules, normalizeSettings } from './settings'
import { computeMonth } from './month'
import { categoryColor, categoryColors, categoryIcon, ICONS, PALETTE } from './categories'
import type { Expense } from './types'

afterEach(() => vi.useRealTimers())

describe('dates are IST calendar days', () => {
  it('rolls over at IST midnight, not at 18:30 or UTC midnight', () => {
    // 31 Aug 2026 19:00 IST — the instant the 1.0 dashboard jumped to September.
    expect(toAppDateISO(new Date('2026-08-31T13:30:00Z'))).toBe('2026-08-31')
    expect(toAppDateISO(new Date('2026-08-31T18:29:00Z'))).toBe('2026-08-31')
    expect(toAppDateISO(new Date('2026-08-31T18:30:00Z'))).toBe('2026-09-01')
  })
  it('today follows the pinned clock', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-31T13:30:00Z'))
    expect(todayISO()).toBe('2026-08-31')
  })
  it('month and day arithmetic stays on the calendar', () => {
    expect(monthBounds(2028, 2)).toEqual({ first: '2028-02-01', last: '2028-02-29' })
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysISO('2026-03-01', -1)).toBe('2026-02-28')
    expect(daysBetween('2026-01-30', '2026-03-01')).toBe(30)
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 })
    expect(shiftMonth({ year: 2026, month: 11 }, 14)).toEqual({ year: 2028, month: 1 })
    expect(weekdayOf('2026-12-19')).toBe(6)
    expect(splitISO('nope')).toBeNull()
  })
  it('relative day labels', () => {
    expect(relativeDay('2026-12-19', '2026-12-19')).toBe('Today')
    expect(relativeDay('2026-12-18', '2026-12-19')).toBe('Yesterday')
    expect(relativeDay('2026-12-15', '2026-12-19')).toBe('Tue, 15 Dec')
    expect(relativeDay('2025-12-15', '2026-12-19')).toBe('15 Dec 2025')
  })
})

describe('money', () => {
  it('uses Indian grouping', () => {
    expect(money(123456)).toBe('₹1,23,456.00')
    expect(moneyShort(123456.4)).toBe('₹1,23,456')
    expect(moneyShort(45.5)).toBe('₹45.50')
    expect(moneyCompact(125000)).toBe('₹1.3L')
    expect(moneyCompact(4500)).toBe('₹4.5k')
    expect(money('x')).toBe('₹0.00')
  })
})

describe('settings', () => {
  it('reads a 1.x settings row and fills the new keys', () => {
    const s = normalizeSettings({ trackBilling: false, alertRules: [{ scope: 'total', percent: 80 }] })
    expect(s.trackBilling).toBe(false)
    expect(s.alertRules).toEqual([{ scope: 'total', percent: 80 }])
    expect(s.notify.hour).toBe(21)
    expect(s.typeIcons).toEqual({})
  })
  it('drops bad and duplicate alert rules', () => {
    expect(alertRules([{ scope: 'total', percent: 90 }, { scope: 'total', percent: 90.2 }, { scope: 'x', percent: 5 }, { scope: 'billed', percent: -1 }, null])).toEqual([{ scope: 'total', percent: 90 }])
    expect(normalizeSettings('garbage').alertRules.length).toBe(4)
  })
})

describe('month status', () => {
  const e = (date: string, amount: number, type = 'Food', billed = false): Expense => ({ id: Math.random(), date, amount, type, billed, note: '' })
  it('totals, budget, pace and like-for-like comparison', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-10T06:00:00Z'))
    const all = [e('2026-06-01', 1000), e('2026-06-05', 500, 'Travel', true), e('2026-05-03', 800), e('2026-05-20', 5000), e('2026-07-01', 99)]
    const s = computeMonth(all, { year: 2026, month: 6 }, { monthly_billed_budget: 1000, monthly_unbilled_budget: 5000 }, { trackBilling: true, categoryBudgets: { Food: 2000, Rent: 100 } })
    expect(s.total).toBe(1500)
    expect(s.billed).toBe(500)
    expect(s.budget.total).toBe(6000)
    expect(s.elapsed).toBe(10)
    expect(s.daysLeft).toBe(20)
    expect(s.remaining).toBe(4500)
    expect(s.perDayLeft).toBeCloseTo(4500 / 21)
    expect(s.projected).toBeCloseTo(4500)
    expect(s.previousTotal).toBe(5800)
    expect(s.previousToDate).toBe(800)
    expect(s.byType.map((t) => [t.type, t.amount, t.limit])).toEqual([['Food', 1000, 2000], ['Travel', 500, null], ['Rent', 0, 100]])
  })
  it('a finished month counts all its days', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-10T06:00:00Z'))
    const s = computeMonth([], { year: 2026, month: 2 }, null, { trackBilling: false, categoryBudgets: {} })
    expect(s.elapsed).toBe(28)
    expect(s.daysLeft).toBe(0)
    expect(s.budget.set).toBe(false)
  })
})

describe('categories', () => {
  it('keeps a stable colour and guesses icons', () => {
    expect(categoryColor('Food')).toBe(categoryColor('Food'))
    expect(categoryColor('Food', { Food: '#123456' })).toBe('#123456')
    expect(categoryColor('Food', { Food: 'red;background:url(x)' })).not.toContain('url')
    expect(categoryIcon('Transportation')).toBe('taxi')
    expect(categoryIcon('Zzz')).toBe('tag')
  })
  it('never gives two categories in one chart the same colour, while there are colours left', () => {
    const names = Array.from({ length: PALETTE.length }, (_, i) => `Type ${i}`)
    expect(new Set(names.map(categoryColors(names))).size).toBe(PALETTE.length)
    expect(categoryColors([...names].reverse())('Type 3')).toBe(categoryColors(names)('Type 3'))
    expect(categoryColors(names, { 'Type 3': '#123456' })('Type 3')).toBe('#123456')
    expect(PALETTE).toContain(categoryColors([...names, 'One more'])('One more'))
  })
  it('only guesses icons that exist, and keeps an emoji someone chose', () => {
    for (const n of ['Food', 'Groceries', 'Fuel', 'Rent', 'EMI', 'Office', 'Misc', 'Zzz']) expect(ICONS[categoryIcon(n)], n).toBeTruthy()
    expect(categoryIcon('Food', { Food: '🍕' })).toBe('🍕')
    expect(categoryIcon('Food', { Food: 'pizza' })).toBe('pizza')
  })
})
