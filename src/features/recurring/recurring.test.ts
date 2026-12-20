import { describe, expect, it } from 'vitest'
import { dueRules, ordinal, recurringDateFor, upcomingRules } from './recurring'
import type { RecurringRule } from '@/lib/types'

const rule = (p: Partial<RecurringRule>): RecurringRule => ({
  id: 1, amount: 100, type: 'Rent', note: 'Rent', billed: false, day_of_month: 1, active: true, last_added_year: null, last_added_month: null, ...p,
})

describe('recurring', () => {
  it('clamps day 31 to the end of short months', () => {
    expect(recurringDateFor({ day_of_month: 31 }, 2026, 2)).toBe('2026-02-28')
    expect(recurringDateFor({ day_of_month: 31 }, 2028, 2)).toBe('2028-02-29')
    expect(recurringDateFor({ day_of_month: 31 }, 2026, 6)).toBe('2026-06-30')
    expect(recurringDateFor({ day_of_month: 5 }, 2026, 12)).toBe('2026-12-05')
  })
  it('is due once its day has come, and only once a month', () => {
    const r = rule({ day_of_month: 5 })
    expect(dueRules([r], { year: 2026, month: 12, day: 4 })).toHaveLength(0)
    expect(dueRules([r], { year: 2026, month: 12, day: 5 })).toHaveLength(1)
    expect(dueRules([{ ...r, last_added_year: 2026, last_added_month: 12 }], { year: 2026, month: 12, day: 20 })).toHaveLength(0)
    expect(dueRules([{ ...r, last_added_year: 2026, last_added_month: 11 }], { year: 2026, month: 12, day: 20 })).toHaveLength(1)
  })
  it('day 31 is due on the 28th of February', () => {
    expect(dueRules([rule({ day_of_month: 31 })], { year: 2026, month: 2, day: 28 })).toHaveLength(1)
  })
  it('ignores paused rules', () => {
    expect(dueRules([rule({ active: false })], { year: 2026, month: 12, day: 20 })).toHaveLength(0)
  })
  it('lists the rest of the month as upcoming', () => {
    expect(upcomingRules([rule({ day_of_month: 25 })], { year: 2026, month: 12, day: 20 })).toHaveLength(1)
  })
  it('ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 31].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '31st'])
  })
})
