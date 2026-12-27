import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CalendarClock, ChevronDown, Repeat } from 'lucide-react'
import { useAuth, useUser } from '@/lib/auth'
import { keys, useExpenses, useRecurring } from '@/lib/data'
import { supabase, errorMessage } from '@/lib/supabase'
import { formatDate, splitISO, todayISO } from '@/lib/dates'
import { money } from '@/lib/money'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/cn'
import { Button, CategoryIcon, Money } from '@/components/ui'
import { comingUp, ordinal, suggestRecurring, type RecurringSuggestion } from './recurring'

const DAYS = 10

/** Home card: rent, EMIs and subscriptions falling in the next few days, so the money is there. */
export function ComingUp() {
  const { rules, available } = useRecurring()
  const [open, setOpen] = useState(false)
  const today = todayISO()
  const list = useMemo(() => (available ? comingUp(rules, today, DAYS) : []), [rules, available, today])
  if (!list.length) return null
  const total = list.reduce((s, u) => s + u.rule.amount, 0)
  const when = (days: number) => (days === 1 ? 'tomorrow' : `in ${days} days`)
  return (
    <section className="card animate-rise overflow-hidden">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left sm:px-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-info/12 text-info">
          <CalendarClock className="size-4.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">
            <Money value={total} /> coming up
          </span>
          <span className="block truncate text-xs text-ink-3">
            {list[0].rule.note} {when(list[0].days)}
            {list.length > 1 ? ` · ${list.length - 1} more within ${DAYS} days` : ''}
          </span>
        </span>
        <ChevronDown className={cn('size-5 text-ink-3 transition', !open && '-rotate-90')} />
      </button>
      {open && (
        <ul className="divide-y divide-line border-t border-line px-4 sm:px-5">
          {list.map(({ rule, date, days }) => (
            <li key={rule.id} className="flex items-center gap-3 py-3">
              <CategoryIcon name={rule.type} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{rule.note}</span>
                <span className="block text-xs text-ink-3">
                  {formatDate(date, { short: true })} · {when(days)}
                </span>
              </span>
              <Money value={rule.amount} className="text-sm font-medium" />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** "Netflix looks monthly": offers a rule for what you keep logging by hand. */
export function RecurringSuggestions({ limit = 10 }: { limit?: number }) {
  const user = useUser()
  const { settings, saveSettings } = useAuth()
  const { expenses } = useExpenses()
  const { rules, available, isLoading } = useRecurring()
  const qc = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const today = todayISO()
  const list = useMemo(
    () => (available && !isLoading ? suggestRecurring(expenses, rules, settings.ignoredRecurring, today).slice(0, limit) : []),
    [available, isLoading, expenses, rules, settings.ignoredRecurring, today, limit],
  )
  if (!list.length) return null

  const accept = async (s: RecurringSuggestion) => {
    setBusy(s.key)
    // Already logged this month: the first offer is next month's.
    const last = splitISO(s.last)!, now = splitISO(today)!
    const done = last.year === now.year && last.month === now.month
    const { error } = await supabase.from('recurring_expenses').insert([
      {
        user_id: user.id, amount: s.amount, type: s.type, note: s.note, billed: s.billed, day_of_month: s.day, active: true,
        last_added_year: done ? now.year : null, last_added_month: done ? now.month : null,
      },
    ])
    if (error) toast(errorMessage(error), 'error')
    else toast(`${s.note} will be offered on the ${ordinal(s.day)} of each month`, 'success')
    await qc.invalidateQueries({ queryKey: keys.recurring(user.id) })
    setBusy(null)
  }

  return (
    <>
      {list.map((s) => (
        <section key={s.key} className="card animate-rise p-4">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-line bg-surface-2 text-ink-2">
              <Repeat className="size-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">“{s.note}” looks monthly</p>
              <p className="text-sm text-ink-3">
                <span className="money">{money(s.amount)}</span> around the {ordinal(s.day)}, {s.months} months running. Offer it to you each month?
              </p>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="secondary" className="flex-auto" onClick={() => saveSettings({ ignoredRecurring: [...settings.ignoredRecurring, s.key] })}>
              No thanks
            </Button>
            <Button size="sm" variant="soft" className="flex-auto" loading={busy === s.key} onClick={() => accept(s)}>
              Make it recurring
            </Button>
          </div>
        </section>
      ))}
    </>
  )
}
