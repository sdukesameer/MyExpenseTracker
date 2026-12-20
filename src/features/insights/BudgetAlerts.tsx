/* ---------------------------------------------------------------------------
   Budget alert levels

   Each level (e.g. 90% of total, 100% of billed) fires once per calendar
   month, the first time spending crosses it; only the highest newly crossed
   level per scope is announced. What has fired is kept per user per month in
   localStorage ('et:alerts:<uid>:<yyyy-mm>', the 1.x key), so a reload does
   not replay every alert. Changing the budget or the levels re-arms them.

   The toast is always shown; when the person has allowed notifications (Settings
   → Notifications), the same message also goes to the system tray, which is
   what reaches you when the app is installed and in the background.
   --------------------------------------------------------------------------- */

import { useEffect, useRef } from 'react'
import { useAuth } from '@/lib/auth'
import { useMonthStatus } from '@/lib/month'
import { monthKey, currentYM } from '@/lib/dates'
import { money } from '@/lib/money'
import { toast } from '@/lib/toast'
import type { AlertScope } from '@/lib/types'
import { crossedAlerts } from './compute'

const storageKey = (uid: string, ym = currentYM()) => `et:alerts:${uid}:${monthKey(ym)}`

function loadFired(uid: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(storageKey(uid)) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

function saveFired(uid: string, fired: Set<string>) {
  try {
    localStorage.setItem(storageKey(uid), JSON.stringify([...fired]))
  } catch {
    /* private mode: alerts just replay after a reload */
  }
}

/** Re-arm every level for this month (after the budget or the levels change). */
export function resetFiredAlerts(uid: string) {
  saveFired(uid, new Set())
}

export function alertMessage(scope: AlertScope, percent: number, ruleLevel: number, spent: number, budget: number) {
  const what = scope === 'total' ? 'your total budget' : `your ${scope} budget`
  return ruleLevel >= 100
    ? `You've used all of ${what} — ${money(spent)} of ${money(budget)}.`
    : `${Math.round(percent)}% of ${what} used — ${money(spent)} of ${money(budget)}.`
}

export function BudgetAlertsWatcher() {
  const { user, settings } = useAuth()
  const { status, isLoading } = useMonthStatus()
  const uid = user?.id
  const last = useRef<string>('')

  useEffect(() => {
    if (!uid || isLoading || !settings.budgetAlerts || !status.budget.set) return
    // Only when something relevant actually changed.
    const sig = `${status.total}|${status.billed}|${status.budget.total}|${status.budget.billed}|${JSON.stringify(settings.alertRules)}`
    if (sig === last.current) return
    last.current = sig

    const already = loadFired(uid)
    const { fired, announce } = crossedAlerts(
      settings.alertRules,
      {
        total: { spent: status.total, budget: status.budget.total },
        billed: { spent: status.billed, budget: status.budget.billed },
        unbilled: { spent: status.unbilled, budget: status.budget.unbilled },
      },
      already,
      settings.trackBilling,
    )
    if (!fired.length) return
    fired.forEach((k) => already.add(k))
    saveFired(uid, already)

    for (const a of announce) {
      const message = alertMessage(a.scope, a.percent, a.rule.percent, a.usage.spent, a.usage.budget)
      toast(message, a.rule.percent >= 100 ? 'error' : 'warning', { duration: 7000 })
      notify(a.rule.percent >= 100 ? 'Budget used up' : 'Budget alert', message, `budget-${a.scope}`)
    }
  }, [uid, isLoading, status, settings.budgetAlerts, settings.alertRules, settings.trackBilling])

  return null
}

function notify(title: string, body: string, tag: string) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !('serviceWorker' in navigator)) return
    navigator.serviceWorker.ready
      .then((reg) => reg.showNotification(title, { body, tag, icon: '/icons/android-chrome-192x192.png', badge: '/icons/favicon-32x32.png', data: { url: '/budget' } }))
      .catch(() => undefined)
  } catch {
    /* unsupported */
  }
}
