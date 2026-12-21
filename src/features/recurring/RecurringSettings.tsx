import { useState, type FormEvent } from 'react'
import { Copy, Pause, Play, Plus, Trash2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth, useUser } from '@/lib/auth'
import { keys, useRecurring, useTypes, validateExpense } from '@/lib/data'
import { supabase, errorMessage } from '@/lib/supabase'
import { toast } from '@/lib/toast'
import { confirmDialog } from '@/lib/confirm'
import { todayISO, todayParts } from '@/lib/dates'
import { cn } from '@/lib/cn'
import type { RecurringRule } from '@/lib/types'
import { Button, CategoryIcon, Field, IconButton, Money, Notice, Sheet, Switch } from '@/components/ui'
import { SettingsSection } from '@/components/Section'
import { RecurringSuggestions } from './ComingUp'
import { RECURRING_SQL, dueRules, handledThisMonth, ordinal } from './recurring'

type Draft = { id?: number; amount: string; type: string; note: string; billed: boolean; day: string }
const blank = (): Draft => ({ amount: '', type: '', note: '', billed: false, day: String(todayParts().day) })

export function RecurringSettings() {
  const user = useUser()
  const { settings } = useAuth()
  const qc = useQueryClient()
  const { rules, available, isLoading } = useRecurring()
  const [draft, setDraft] = useState<Draft | null>(null)
  const today = todayParts()
  const refresh = () => qc.invalidateQueries({ queryKey: keys.recurring(user.id) })

  if (!isLoading && !available) return <MissingTable />

  const monthly = rules.filter((r) => r.active).reduce((s, r) => s + r.amount, 0)
  const due = new Set(dueRules(rules, today).map((r) => r.id))

  const toggle = async (rule: RecurringRule) => {
    const { error } = await supabase.from('recurring_expenses').update({ active: !rule.active, updated_at: new Date().toISOString() }).eq('id', rule.id).eq('user_id', user.id)
    if (error) toast(errorMessage(error), 'error')
    else toast(rule.active ? `Paused ${rule.note}` : `Resumed ${rule.note}`, 'success')
    await refresh()
  }

  const remove = async (rule: RecurringRule) => {
    const ok = await confirmDialog({ title: `Delete “${rule.note}”?`, message: 'Expenses it already added are kept.', confirmLabel: 'Delete', danger: true })
    if (!ok) return
    const { error } = await supabase.from('recurring_expenses').delete().eq('id', rule.id).eq('user_id', user.id)
    if (error) toast(errorMessage(error), 'error')
    else toast('Recurring expense deleted', 'success')
    await refresh()
  }

  return (
    <SettingsSection
      title="Recurring"
      description="Rent, EMIs, subscriptions. Each month they are offered on Home on their day — you add or skip them; nothing is filed by itself."
    >
      {rules.length > 0 && (
        <p className="mb-3 text-sm text-ink-2">
          <Money value={monthly} className="font-semibold text-ink" /> a month across {rules.filter((r) => r.active).length} active
        </p>
      )}
      <div className="space-y-1.5">
        {rules.map((rule) => {
          const handled = handledThisMonth(rule, today.year, today.month)
          return (
            <div key={rule.id} className={cn('flex items-center gap-2 rounded-2xl border border-line bg-surface-2/50 p-2.5', !rule.active && 'opacity-60')}>
              <button
                type="button"
                aria-label={`Edit ${rule.note}`}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
                onClick={() => setDraft({ id: rule.id, amount: String(rule.amount), type: rule.type, note: rule.note, billed: rule.billed, day: String(rule.day_of_month) })}
              >
                <CategoryIcon name={rule.type} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-medium">{rule.note}</span>
                    <Money value={rule.amount} className="shrink-0 font-semibold" />
                  </span>
                  <span className="block truncate text-xs text-ink-3">
                    {rule.type} · every {ordinal(rule.day_of_month)}
                    {settings.trackBilling && rule.billed ? ' · billed' : ''}
                    {!rule.active ? ' · paused' : handled ? ' · done this month' : due.has(rule.id) ? ' · due now' : ''}
                  </span>
                </span>
              </button>
              <IconButton label={rule.active ? `Pause ${rule.note}` : `Resume ${rule.note}`} className="size-9 shrink-0" onClick={() => toggle(rule)}>
                {rule.active ? <Pause className="size-4" /> : <Play className="size-4" />}
              </IconButton>
              <IconButton label={`Delete ${rule.note}`} className="size-9 shrink-0 hover:bg-bad/15 hover:text-bad" onClick={() => remove(rule)}>
                <Trash2 className="size-4" />
              </IconButton>
            </div>
          )
        })}
        {!isLoading && !rules.length && <p className="py-2 text-sm text-ink-3">Nothing recurring yet. Add rent, an EMI or a subscription and it will be offered to you each month.</p>}
      </div>
      <Button className="mt-4" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setDraft({ ...blank(), billed: settings.trackBilling && settings.defaultBilled })}>
        Add recurring expense
      </Button>
      <div className="mt-4 space-y-3 empty:hidden">
        <RecurringSuggestions />
      </div>
      <RuleEditor draft={draft} onClose={() => setDraft(null)} onSaved={refresh} />
    </SettingsSection>
  )
}

function RuleEditor({ draft, onClose, onSaved }: { draft: Draft | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const user = useUser()
  const { settings } = useAuth()
  const { names } = useTypes()
  const [form, setForm] = useState<Draft>(blank())
  const [busy, setBusy] = useState(false)
  const [seen, setSeen] = useState<Draft | null>(null)
  if (draft !== seen) {
    setSeen(draft)
    if (draft) setForm(draft)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const amount = Math.round(Number(form.amount) * 100) / 100
    const day = Number.parseInt(form.day, 10)
    const problem = validateExpense({ amount, type: form.type, note: form.note, date: todayISO(), billed: form.billed }) ?? (day >= 1 && day <= 31 ? null : 'Pick a day between 1 and 31')
    if (problem) return toast(problem, 'error')
    setBusy(true)
    const row = { amount, type: form.type, note: form.note.trim(), billed: settings.trackBilling && form.billed, day_of_month: day, updated_at: new Date().toISOString() }
    const { error } = form.id
      ? await supabase.from('recurring_expenses').update(row).eq('id', form.id).eq('user_id', user.id)
      : await supabase.from('recurring_expenses').insert([{ ...row, user_id: user.id, active: true }])
    setBusy(false)
    if (error) return toast(errorMessage(error), 'error')
    toast(form.id ? 'Saved' : 'Recurring expense added', 'success')
    await onSaved()
    onClose()
  }

  return (
    <Sheet
      open={!!draft}
      onClose={onClose}
      title={form.id ? 'Edit recurring expense' : 'New recurring expense'}
      subtitle="Offered on Home from this day each month. A day past the month's end lands on its last day."
    >
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="What is it" className="sm:col-span-2">
          <input className="field" required maxLength={500} placeholder="House rent" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} data-autofocus />
        </Field>
        <Field label="Amount (₹)">
          <input className="field num" required inputMode="decimal" placeholder="18000" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/[^\d.]/g, '') })} />
        </Field>
        <Field label="Day of month">
          <input className="field num" required type="number" min={1} max={31} value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} />
        </Field>
        <Field label="Type" className="sm:col-span-2">
          <select className="field" required value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            <option value="">Choose a type…</option>
            {[...new Set([...names, ...(form.type ? [form.type] : [])])].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </Field>
        {settings.trackBilling && (
          <div className="flex items-center justify-between rounded-2xl border border-line bg-surface-2/50 px-3.5 py-2.5 sm:col-span-2">
            <span className="text-sm font-medium">Billed (someone pays it back)</span>
            <Switch checked={form.billed} onChange={(v) => setForm({ ...form, billed: v })} label="Billed" />
          </div>
        )}
        <div className="flex gap-2 pt-2 sm:col-span-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" loading={busy}>
            {form.id ? 'Save' : 'Add'}
          </Button>
        </div>
      </form>
    </Sheet>
  )
}

function MissingTable() {
  const copy = () =>
    navigator.clipboard?.writeText(RECURRING_SQL).then(
      () => toast('SQL copied', 'success'),
      () => toast('Copy failed — select the text and copy it', 'error'),
    )
  return (
    <SettingsSection title="Recurring" description="Rent, EMIs and subscriptions, offered to you each month.">
      <Notice tone="warn">
        This needs one database table that has not been created yet. Run this once in the Supabase SQL editor (or <code>./scripts/db query</code>), then reload.
      </Notice>
      <pre className="mt-3 max-h-56 overflow-auto rounded-2xl border border-line bg-bg-2 p-3 text-xs leading-relaxed text-ink-2">{RECURRING_SQL}</pre>
      <Button className="mt-3" variant="secondary" icon={<Copy className="size-4" />} onClick={copy}>
        Copy SQL
      </Button>
    </SettingsSection>
  )
}
