/* A complete, restorable snapshot of everything the account owns — not the
   filtered view the Excel export gives. Same format as 1.x backups. */

import { supabase } from '@/lib/supabase'
import { APP_TIMEZONE } from '@/lib/dates'
import type { Settings } from '@/lib/types'
import { backupFilename, downloadBlob } from './export'

const PAGE = 1000

async function fetchAll(table: string, userId: string, order?: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = []
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select('*').eq('user_id', userId)
    if (order) q = q.order(order)
    const { data, error } = await q.range(from, from + PAGE - 1)
    if (error) throw error
    out.push(...(data ?? []))
    if (!data || data.length < PAGE) break
  }
  return out
}

export async function downloadBackup(user: { id: string; email?: string }, settings: Settings): Promise<number> {
  const [expenses, types, budgets] = await Promise.all([fetchAll('expenses', user.id, 'date'), fetchAll('expense_types', user.id, 'name'), fetchAll('user_budgets', user.id)])
  // Optional table — left out when the migration was never run.
  const recurring = await fetchAll('recurring_expenses', user.id).catch(() => [])
  const backup = {
    format: 'my-expense-tracker-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    exportedFor: user.email,
    timezone: APP_TIMEZONE,
    counts: { expenses: expenses.length, expense_types: types.length, user_budgets: budgets.length, recurring_expenses: recurring.length },
    settings,
    data: { expenses, expense_types: types, user_budgets: budgets, recurring_expenses: recurring },
  }
  downloadBlob(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }), backupFilename())
  return expenses.length
}
