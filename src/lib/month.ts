import { useMemo } from 'react'
import { useAuth } from './auth'
import { useBudgets, useExpenses } from './data'
import { compareYM, currentYM, daysInMonth, monthBounds, previousMonth, todayParts, withinRange, type YearMonth } from './dates'
import type { Expense } from './types'

export interface MonthStatus {
  ym: YearMonth
  expenses: Expense[]
  total: number
  billed: number
  unbilled: number
  count: number
  budget: { total: number; billed: number; unbilled: number; set: boolean }
  /** 0..n, spent / budget. */
  ratio: number
  remaining: number
  /** Days in the month, days gone (incl. today) and days left after today. */
  days: number
  elapsed: number
  daysLeft: number
  /** What can be spent per remaining day to finish on budget. */
  perDayLeft: number
  /** Spend so far ÷ days gone. */
  dailyAverage: number
  /** Where the month ends at the current pace. */
  projected: number
  previousTotal: number
  /** The previous month's spend up to the same day, for a like-for-like comparison. */
  previousToDate: number
  byType: { type: string; amount: number; count: number; limit: number | null }[]
  isCurrent: boolean
}

export function computeMonth(all: Expense[], ym: YearMonth, budgetRow: { monthly_billed_budget: number; monthly_unbilled_budget: number } | null, opts: {
  trackBilling: boolean
  categoryBudgets: Record<string, number>
}): MonthStatus {
  const { first, last } = monthBounds(ym.year, ym.month)
  const expenses = all.filter((e) => withinRange(e.date, first, last))
  let billed = 0, unbilled = 0
  const types = new Map<string, { amount: number; count: number }>()
  for (const e of expenses) {
    if (e.billed) billed += e.amount
    else unbilled += e.amount
    const t = types.get(e.type) ?? { amount: 0, count: 0 }
    t.amount += e.amount
    t.count++
    types.set(e.type, t)
  }
  const total = billed + unbilled
  const bBilled = budgetRow?.monthly_billed_budget ?? 0
  const bUnbilled = budgetRow?.monthly_unbilled_budget ?? 0
  const budgetTotal = bBilled + bUnbilled
  const days = daysInMonth(ym.year, ym.month)
  const now = currentYM()
  const cmp = compareYM(ym, now)
  const today = todayParts()
  const elapsed = cmp < 0 ? days : cmp > 0 ? 0 : today.day
  const daysLeft = days - elapsed
  const remaining = budgetTotal - total
  const dailyAverage = elapsed ? total / elapsed : 0

  const prev = previousMonth(ym)
  const pb = monthBounds(prev.year, prev.month)
  const prevDays = daysInMonth(prev.year, prev.month)
  const cutoff = `${prev.year}-${String(prev.month).padStart(2, '0')}-${String(Math.min(elapsed || days, prevDays)).padStart(2, '0')}`
  let previousTotal = 0, previousToDate = 0
  for (const e of all) {
    if (!withinRange(e.date, pb.first, pb.last)) continue
    previousTotal += e.amount
    if (e.date <= cutoff) previousToDate += e.amount
  }

  const byType = [...types.entries()]
    .map(([type, v]) => ({ type, ...v, limit: opts.categoryBudgets[type] > 0 ? opts.categoryBudgets[type] : null }))
    .sort((a, b) => b.amount - a.amount)
  // Categories with a limit but nothing spent yet still show, so the limit is visible.
  for (const [type, limit] of Object.entries(opts.categoryBudgets))
    if (limit > 0 && !types.has(type)) byType.push({ type, amount: 0, count: 0, limit })

  return {
    ym,
    expenses,
    total,
    billed,
    unbilled,
    count: expenses.length,
    budget: { total: budgetTotal, billed: bBilled, unbilled: bUnbilled, set: budgetTotal > 0 },
    ratio: budgetTotal > 0 ? total / budgetTotal : 0,
    remaining,
    days,
    elapsed,
    daysLeft,
    perDayLeft: daysLeft > 0 && remaining > 0 ? remaining / (cmp === 0 ? daysLeft + 1 : daysLeft) : 0,
    dailyAverage,
    projected: cmp === 0 && elapsed ? dailyAverage * days : total,
    previousTotal,
    previousToDate,
    byType,
    isCurrent: cmp === 0,
  }
}

export function useMonthStatus(ym: YearMonth = currentYM()) {
  const { settings } = useAuth()
  const { expenses, isLoading } = useExpenses()
  const { budgetFor, isLoading: bl } = useBudgets()
  const row = budgetFor(ym.year, ym.month)
  const status = useMemo(
    () => computeMonth(expenses, ym, row, { trackBilling: settings.trackBilling, categoryBudgets: settings.categoryBudgets }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [expenses, ym.year, ym.month, row, settings.trackBilling, settings.categoryBudgets],
  )
  return { status, isLoading: isLoading || bl }
}
