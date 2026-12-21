import { describe, expect, it } from 'vitest'
import { comingUp, dueRules, ordinal, recurringDateFor, suggestRecurring, upcomingRules } from './recurring'
import type { Expense, RecurringRule } from '@/lib/types'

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

describe('coming up', () => {
  it('looks across the end of the month and skips what is handled', () => {
    const list = [rule({ id: 1, day_of_month: 1 }), rule({ id: 2, day_of_month: 24 }), rule({ id: 3, day_of_month: 24, last_added_year: 2026, last_added_month: 12 }), rule({ id: 4, day_of_month: 22 })]
    expect(comingUp(list, '2026-12-22').map((u) => [u.rule.id, u.date, u.days])).toEqual([
      [2, '2026-12-24', 2],
      [1, '2027-01-01', 10],
    ])
  })
})

describe('suggesting recurring expenses', () => {
  let id = 0
  const e = (date: string, amount: number, note: string): Expense => ({ id: ++id, amount, type: 'Subscription', note, date, billed: false })
  const netflix = [e('2026-10-05', 199, 'Netflix'), e('2026-11-05', 199, 'netflix'), e('2026-12-06', 199, 'Netflix')]
  it('finds the same thing once a month, three months running', () => {
    expect(suggestRecurring(netflix, [], [], '2026-12-22')).toMatchObject([{ key: 'netflix', amount: 199, day: 5, months: 3, last: '2026-12-06' }])
    // Before this month's has been logged, last month's run still counts.
    expect(suggestRecurring([e('2026-09-05', 199, 'Netflix'), ...netflix.slice(0, 2)], [], [], '2026-12-02')).toHaveLength(1)
  })
  it('leaves out rules you have, ones you declined, and habits', () => {
    expect(suggestRecurring(netflix, [rule({ note: 'Netflix' })], [], '2026-12-22')).toEqual([])
    expect(suggestRecurring(netflix, [], ['netflix'], '2026-12-22')).toEqual([])
    expect(suggestRecurring([...netflix, e('2026-11-20', 199, 'Netflix')], [], [], '2026-12-22')).toEqual([])
    expect(suggestRecurring([e('2026-10-05', 100, 'Lunch'), e('2026-11-05', 300, 'Lunch'), e('2026-12-05', 90, 'Lunch')], [], [], '2026-12-22')).toEqual([])
    expect(suggestRecurring(netflix.slice(1), [], [], '2026-12-22')).toEqual([])
  })
})
