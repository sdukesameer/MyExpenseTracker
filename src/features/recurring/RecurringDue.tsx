import { useMemo, useState } from 'react'
import { Check, Repeat, SkipForward } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth, useUser } from '@/lib/auth'
import { invalidateLedger, keys, useRecurring } from '@/lib/data'
import { supabase, errorMessage } from '@/lib/supabase'
import { toast } from '@/lib/toast'
import { money } from '@/lib/money'
import { formatDate, MONTH_NAMES, todayParts } from '@/lib/dates'
import type { RecurringRule } from '@/lib/types'
import { Button, CategoryIcon, IconButton, Money } from '@/components/ui'
import { dueRules, recurringDateFor } from './recurring'

/**
 * Home card: recurring expenses whose day has come this month. Nothing is ever
 * inserted behind your back — each one is added or skipped by a tap, and the
 * rule is stamped with the month so it is never offered (or added) twice.
 */
export function RecurringDue() {
  const user = useUser()
  const { settings } = useAuth()
  const qc = useQueryClient()
  const { rules, available } = useRecurring()
  const [busy, setBusy] = useState<number | 'all' | null>(null)
  const today = todayParts()
  const due = useMemo(() => (available ? dueRules(rules, today) : []), [rules, available, today.year, today.month, today.day]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!due.length) return null

  const stamp = async (rule: RecurringRule) => {
    const { error } = await supabase
      .from('recurring_expenses')
      .update({ last_added_year: today.year, last_added_month: today.month })
      .eq('id', rule.id)
      .eq('user_id', user.id)
    if (error) throw error
  }

  const add = async (rule: RecurringRule) => {
    const { error } = await supabase.from('expenses').insert([
      {
        user_id: user.id,
        amount: rule.amount,
        date: recurringDateFor(rule, today.year, today.month),
        type: rule.type,
        note: rule.note,
        billed: settings.trackBilling ? !!rule.billed : false,
      },
    ])
    if (error) throw error
    await stamp(rule)
  }

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: keys.recurring(user.id) }), invalidateLedger(qc, user.id)])

  const addOne = async (rule: RecurringRule) => {
    setBusy(rule.id)
    try {
      await add(rule)
      toast(`Added ${money(rule.amount)} · ${rule.note}`, 'success')
    } catch (e) {
      toast(`Could not add: ${errorMessage(e)}`, 'error')
    }
    await refresh()
    setBusy(null)
  }

  const skip = async (rule: RecurringRule) => {
    setBusy(rule.id)
    try {
      await stamp(rule)
      toast(`Skipped ${rule.note} for ${MONTH_NAMES[today.month - 1]}`, 'info')
    } catch (e) {
      toast(`Could not skip: ${errorMessage(e)}`, 'error')
    }
    await refresh()
    setBusy(null)
  }

  const addAll = async () => {
    setBusy('all')
    let added = 0
    for (const rule of due) {
      try {
        await add(rule)
        added++
      } catch (e) {
        toast(`Could not add ${rule.note}: ${errorMessage(e)}`, 'error')
      }
    }
    await refresh()
    setBusy(null)
    if (added) toast(`Added ${added} recurring expense${added === 1 ? '' : 's'}`, 'success')
  }

  const total = due.reduce((s, r) => s + r.amount, 0)

  return (
    <section className="card card-pad animate-rise border-brand/25">
      <div className="mb-3 flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-line bg-surface-2 text-ink-2">
          <Repeat className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-medium">{due.length === 1 ? '1 recurring is due' : `${due.length} recurring are due`}</h2>
          <p className="text-sm text-ink-3">
            <Money value={total} /> · add what you paid, skip the rest
          </p>
        </div>
        {due.length > 1 && (
          <Button size="sm" variant="soft" loading={busy === 'all'} disabled={busy !== null} onClick={addAll}>
            Add all
          </Button>
        )}
      </div>
      <div className="-mx-1 space-y-1">
        {due.map((rule) => (
          <div key={rule.id} className="flex items-center gap-3 rounded-2xl px-1 py-2">
            <CategoryIcon name={rule.type} />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 font-medium wrap-anywhere">{rule.note}</p>
              <p className="line-clamp-2 text-xs text-ink-3">
                <span className="sm:hidden">
                  <Money value={rule.amount} className="text-sm font-medium text-ink" /> ·{' '}
                </span>
                {rule.type} · {formatDate(recurringDateFor(rule, today.year, today.month), { short: true })}
                {settings.trackBilling && rule.billed ? ' · billed' : ''}
              </p>
            </div>
            <Money value={rule.amount} className="font-medium max-sm:hidden" />
            <IconButton label={`Skip ${rule.note} this month`} disabled={busy !== null} onClick={() => skip(rule)} className="size-9">
              <SkipForward className="size-4" />
            </IconButton>
            <IconButton
              label={`Add ${rule.note}`}
              disabled={busy !== null}
              onClick={() => addOne(rule)}
              className="size-9 bg-good/15 text-good hover:bg-good/25 hover:text-good"
            >
              <Check className="size-4" />
            </IconButton>
          </div>
        ))}
      </div>
    </section>
  )
}
