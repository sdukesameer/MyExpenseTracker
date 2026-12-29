import { useMemo, useState, type FormEvent } from 'react'
import { BellRing, CalendarRange, Copy, Plus, Target, Trash2 } from 'lucide-react'
import { useAuth, useUser } from '@/lib/auth'
import { useBudgets, useSaveBudget, useTypes } from '@/lib/data'
import { useMonthStatus } from '@/lib/month'
import { compareYM, currentYM, monthLabel, MONTH_NAMES, previousMonth, shiftMonth, type YearMonth } from '@/lib/dates'
import { money, moneyShort } from '@/lib/money'
import { MAX_AMOUNT } from '@/lib/config'
import { MAX_ALERT_RULES } from '@/lib/settings'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/cn'
import type { AlertRule, AlertScope } from '@/lib/types'
import { BudgetBar, Button, CategoryIcon, Field, IconButton, LedgerCell, Money, MonthNav, Notice, Progress, SectionTitle, Switch } from '@/components/ui'
import { resetFiredAlerts } from '@/features/insights/BudgetAlerts'

export default function Budget() {
  const now = currentYM()
  const [ym, setYm] = useState<YearMonth>(now)
  const { status: s, isLoading } = useMonthStatus(ym)
  const cmp = compareYM(ym, now)
  const { settings } = useAuth()

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-3">{cmp === 0 ? 'This month' : cmp < 0 ? 'A past month — set or correct its budget afterwards' : 'Set next month in advance'}</p>
        <div className="flex items-center gap-2">
          {cmp !== 0 && (
            <Button variant="ghost" size="sm" onClick={() => setYm(now)}>
              Today
            </Button>
          )}
          <MonthNav value={ym} onChange={setYm} min={{ year: 2020, month: 1 }} max={shiftMonth(now, 12)} />
        </div>
      </div>

      {isLoading ? (
        <div className="skeleton h-64 rounded-4xl" />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          {overview()}
          <BudgetForm key={`${ym.year}-${ym.month}`} ym={ym} />
        </div>
      )}
      <CategoryLimits ym={ym} />
      <AlertLevels />
    </div>
  )

  function overview() {
    const name = MONTH_NAMES[ym.month - 1]
    if (!s.budget.set)
      return (
        <section className="card flex flex-col justify-center p-5 md:p-6">
          <Target className="size-4.5 text-ink-2" />
          <h2 className="mt-3 text-2xl font-medium">No budget for {name} yet</h2>
          <p className="mt-1 max-w-md text-sm text-ink-2">
            Set one and the dashboard shows what is left, what you can spend per day to stay on track, and alerts you before you go over
          </p>
          <p className="mt-4 text-sm text-ink-2">
            Spent so far: <span className="money num font-medium">{moneyShort(s.total)}</span>
          </p>
        </section>
      )
    const over = s.remaining < 0
    return (
      <section className="passbook flex flex-col">
        <div className="flex-1 p-4 sm:p-5 md:p-6">
          <p className="text-sm text-ink-2">Spent in {monthLabel(ym)}</p>
          <div className="mt-1 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <p className="ruled">
              <span className="money num text-4xl leading-tight font-medium">{moneyShort(s.total)}</span>
            </p>
            <p className={cn('money num text-sm font-medium', over ? 'text-bad' : 'text-good')}>{over ? `Over by ${moneyShort(-s.remaining)}` : `${moneyShort(s.remaining)} left`}</p>
          </div>
          <BudgetBar value={s.ratio} mark={s.isCurrent ? s.elapsed / (s.elapsed + s.daysLeft) : null} className="mt-5" />
          <div className="mt-2 flex justify-between gap-3 text-xs text-ink-3">
            <span>
              <span className="num text-ink">{Math.round(s.ratio * 100)}%</span> of <span className="money num">{moneyShort(s.budget.total)}</span>
            </span>
            {s.isCurrent && (
              <span className="num shrink-0">
                Day {s.elapsed} of {s.elapsed + s.daysLeft}
              </span>
            )}
          </div>
        </div>
        <div className="rule-t grid grid-cols-2">
          {s.isCurrent ? (
            <>
              <LedgerCell label="Per day left" value={s.perDayLeft} sub={s.daysLeft ? `${s.daysLeft + 1} days incl. today` : 'Last day'} />
              <LedgerCell
                label="On pace for"
                value={s.projected}
                sub={s.projected > s.budget.total ? `${moneyShort(s.projected - s.budget.total)} over` : 'Within budget'}
                tone={s.projected > s.budget.total ? 'text-warn' : undefined}
              />
            </>
          ) : (
            <>
              <LedgerCell label="Daily average" value={s.dailyAverage} sub={s.elapsed ? `${s.elapsed} day${s.elapsed === 1 ? '' : 's'}` : 'Not started'} />
              <LedgerCell label="Expenses" value={s.count} plain sub={compareYM(ym, currentYM()) > 0 ? 'Month ahead' : 'Month closed'} />
            </>
          )}
        </div>
        {settings.trackBilling && (
          <div className="rule-t grid sm:grid-cols-2">
            <ScopeBar label="Billed" spent={s.billed} budget={s.budget.billed} />
            <ScopeBar label="Unbilled" spent={s.unbilled} budget={s.budget.unbilled} />
          </div>
        )}
      </section>
    )
  }
}

function ScopeBar({ label, spent, budget }: { label: string; spent: number; budget: number }) {
  return (
    <div className="px-4 py-3 md:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
        <span className="text-ink-2">{label}</span>
        <span className="money num text-ink-3">
          <span className="text-ink">{moneyShort(spent)}</span> / {budget > 0 ? moneyShort(budget) : '—'}
        </span>
      </div>
      <Progress label={`${label} budget used`} value={budget > 0 ? spent / budget : 0} tone={budget > 0 && spent >= budget ? 'bg-bad' : budget > 0 && spent / budget >= 0.85 ? 'bg-warn' : 'bg-ink-3'} className="mt-2" height="h-1.5" />
    </div>
  )
}

/* ------------------------------ budget form ------------------------------ */

function BudgetForm({ ym }: { ym: YearMonth }) {
  const user = useUser()
  const { settings } = useAuth()
  const { budgetFor } = useBudgets()
  const save = useSaveBudget()
  const row = budgetFor(ym.year, ym.month)
  const prevYm = previousMonth(ym)
  const prevRow = budgetFor(prevYm.year, prevYm.month)
  const loaded = { billed: row?.monthly_billed_budget ?? 0, unbilled: row?.monthly_unbilled_budget ?? 0 }
  const [billed, setBilled] = useState(loaded.billed ? String(loaded.billed) : '')
  const [unbilled, setUnbilled] = useState(loaded.unbilled ? String(loaded.unbilled) : '')
  const [total, setTotal] = useState(loaded.billed + loaded.unbilled ? String(loaded.billed + loaded.unbilled) : '')

  // The query can arrive after the first render.
  const [seen, setSeen] = useState(loaded)
  if (seen.billed !== loaded.billed || seen.unbilled !== loaded.unbilled) {
    setSeen(loaded)
    setBilled(loaded.billed ? String(loaded.billed) : '')
    setUnbilled(loaded.unbilled ? String(loaded.unbilled) : '')
    setTotal(loaded.billed + loaded.unbilled ? String(loaded.billed + loaded.unbilled) : '')
  }

  const num = (v: string) => (v.trim() === '' ? 0 : Number(v))
  const next = settings.trackBilling ? { billed: num(billed), unbilled: num(unbilled) } : { billed: 0, unbilled: num(total) }
  const invalid = [next.billed, next.unbilled].some((v) => !Number.isFinite(v) || v < 0 || v > MAX_AMOUNT)
  const unchanged = next.billed === loaded.billed && next.unbilled === loaded.unbilled

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (invalid) return toast(`Budgets must be between ₹0 and ${money(MAX_AMOUNT)}`, 'error')
    if (unchanged) return toast('Change a value to update the budget', 'info')
    const ok = await save.mutateAsync({ year: ym.year, month: ym.month, ...next })
    if (ok && compareYM(ym, currentYM()) === 0) resetFiredAlerts(user.id)
  }
  const copyLast = () => {
    if (!prevRow) return
    setBilled(prevRow.monthly_billed_budget ? String(prevRow.monthly_billed_budget) : '')
    setUnbilled(prevRow.monthly_unbilled_budget ? String(prevRow.monthly_unbilled_budget) : '')
    setTotal(String(prevRow.monthly_billed_budget + prevRow.monthly_unbilled_budget))
  }

  return (
    <form onSubmit={submit} className="card card-pad flex flex-col">
      <SectionTitle
        action={
          prevRow && (prevRow.monthly_billed_budget + prevRow.monthly_unbilled_budget > 0) ? (
            <Button variant="ghost" size="sm" icon={<Copy className="size-4" />} onClick={copyLast}>
              Same as {MONTH_NAMES[prevYm.month - 1].slice(0, 3)}
            </Button>
          ) : undefined
        }
      >
        {row ? 'Budget' : 'Set a budget'} for {MONTH_NAMES[ym.month - 1]}
      </SectionTitle>
      {settings.trackBilling ? (
        <div className="space-y-3">
          <Field label="Unbilled" hint="Your own spending">
            <AmountInput value={unbilled} onChange={setUnbilled} />
          </Field>
          <Field label="Billed" hint="Spending someone pays you back for">
            <AmountInput value={billed} onChange={setBilled} />
          </Field>
          <div className="flex items-center justify-between rounded-2xl bg-surface-2 px-4 py-3">
            <span className="text-sm font-medium text-ink-2">Total budget</span>
            <span className="money num text-lg font-medium">{moneyShort(next.billed + next.unbilled)}</span>
          </div>
        </div>
      ) : (
        <Field label="Monthly budget" hint="One number for everything you spend this month">
          <AmountInput value={total} onChange={setTotal} autoFocus={!row} />
        </Field>
      )}
      <div className="mt-auto pt-5">
        <Button type="submit" className="w-full" loading={save.isPending} disabled={invalid || unchanged}>
          {row ? 'Update budget' : 'Save budget'}
        </Button>
      </div>
    </form>
  )
}

function AmountInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 font-medium text-ink-3">₹</span>
      <input
        className="field num pl-8 text-lg font-medium"
        inputMode="decimal"
        placeholder="0"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))}
      />
    </div>
  )
}

/* ---------------------------- category limits ---------------------------- */

function CategoryLimits({ ym }: { ym: YearMonth }) {
  const { settings, saveSettings } = useAuth()
  const { names } = useTypes()
  const { status: s } = useMonthStatus(ym)
  const [adding, setAdding] = useState('')
  const [amount, setAmount] = useState('')
  const limits = settings.categoryBudgets
  const spent = useMemo(() => new Map(s.byType.map((t) => [t.type, t.amount])), [s.byType])
  const rows = Object.entries(limits)
    .filter(([, v]) => v > 0)
    .map(([type, limit]) => ({ type, limit, spent: spent.get(type) ?? 0 }))
    .sort((a, b) => b.spent / b.limit - a.spent / a.limit)
  const available = names.filter((n) => !(limits[n] > 0))

  const setLimit = (type: string, value: number) => {
    const next = { ...limits }
    if (value > 0) next[type] = value
    else delete next[type]
    return saveSettings({ categoryBudgets: next })
  }

  return (
    <section className="card card-pad">
      <SectionTitle>Category limits</SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-ink-3">A monthly cap per category, applied to every month. They show on the dashboard too.</p>
      {rows.length ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {rows.map((r) => (
            <LimitRow key={r.type} {...r} onChange={(v) => setLimit(r.type, v)} />
          ))}
        </div>
      ) : (
        <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-ink-3">No category limits yet — add one below, e.g. Food ₹8,000</p>
      )}
      {available.length > 0 && (
        <form
          className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4"
          onSubmit={async (e) => {
            e.preventDefault()
            const v = Number(amount)
            if (!adding || !(v > 0) || v > MAX_AMOUNT) return toast('Pick a category and an amount', 'error')
            await setLimit(adding, v)
            setAdding('')
            setAmount('')
          }}
        >
          <Field label="Category" className="min-w-40 flex-1">
            <select className="field" value={adding} onChange={(e) => setAdding(e.target.value)}>
              <option value="">Choose…</option>
              {available.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </Field>
          <Field label="Per month" className="w-40">
            <AmountInput value={amount} onChange={setAmount} />
          </Field>
          <Button type="submit" variant="secondary" icon={<Plus className="size-4" />}>
            Add limit
          </Button>
        </form>
      )}
    </section>
  )
}

function LimitRow({ type, limit, spent, onChange }: { type: string; limit: number; spent: number; onChange: (v: number) => void }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(String(limit))
  const ratio = spent / limit
  return (
    <div className="rounded-2xl border border-line bg-surface-2/40 p-3">
      <div className="flex items-center gap-3">
        <CategoryIcon name={type} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{type}</p>
          <p className="text-xs text-ink-3">
            <Money value={spent} /> of{' '}
            {editing ? null : (
              <button type="button" className="font-medium text-brand-ink hover:underline" onClick={() => setEditing(true)}>
                {moneyShort(limit)}
              </button>
            )}
            {ratio >= 1 ? <span className="ml-1 font-medium text-bad">· over by {moneyShort(spent - limit)}</span> : <span> · {moneyShort(limit - spent)} left</span>}
          </p>
        </div>
        <IconButton label={`Remove the ${type} limit`} className="size-8" onClick={() => onChange(0)}>
          <Trash2 className="size-4" />
        </IconButton>
      </div>
      {editing && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            const v = Number(value)
            if (v > 0 && v <= MAX_AMOUNT) onChange(v)
            setEditing(false)
          }}
        >
          <AmountInput value={value} onChange={setValue} autoFocus />
          <Button type="submit" size="sm" className="h-auto">
            Save
          </Button>
        </form>
      )}
      <Progress label={`${type} budget used`} value={ratio} className="mt-3" height="h-1.5" />
    </div>
  )
}

/* ------------------------------ alert levels ----------------------------- */

function AlertLevels() {
  const user = useUser()
  const { settings, saveSettings } = useAuth()
  const [scope, setScope] = useState<AlertScope>('total')
  const [percent, setPercent] = useState('75')
  const rules = settings.alertRules.filter((r) => settings.trackBilling || r.scope === 'total')

  const save = async (next: AlertRule[]) => {
    await saveSettings({ alertRules: next })
    resetFiredAlerts(user.id)
  }
  const add = async (e: FormEvent) => {
    e.preventDefault()
    const p = Math.round(Number(percent))
    if (!(p > 0 && p <= 500)) return toast('Use a level between 1% and 500%', 'error')
    if (settings.alertRules.length >= MAX_ALERT_RULES) return toast(`At most ${MAX_ALERT_RULES} levels`, 'error')
    const s = settings.trackBilling ? scope : 'total'
    if (settings.alertRules.some((r) => r.scope === s && r.percent === p)) return toast('That level is already set', 'info')
    await save([...settings.alertRules, { scope: s, percent: p }])
    toast(`Alert at ${p}% of ${s === 'total' ? 'the total' : s} budget`, 'success')
  }

  return (
    <section className="card card-pad">
      <div className="flex items-start gap-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-warn/15 text-warn">
          <BellRing className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-medium">Budget alerts</h2>
          <p className="text-sm text-ink-3">Each level alerts once a month, the first time spending crosses it. Push notifications for these are in Settings → Notifications.</p>
        </div>
        <Switch checked={settings.budgetAlerts} onChange={(v) => saveSettings({ budgetAlerts: v })} label="Budget alerts" />
      </div>
      {settings.budgetAlerts && (
        <>
          <div className="mt-4 flex flex-wrap gap-2">
            {rules.length ? (
              rules.map((r) => (
                <span key={`${r.scope}:${r.percent}`} className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-2 py-1 pr-1 pl-3 text-sm">
                  <span className={cn('font-medium', r.percent >= 100 ? 'text-bad' : r.percent >= 85 ? 'text-warn' : 'text-ink')}>{r.percent}%</span>
                  <span className="text-ink-3">{r.scope === 'total' ? 'of total' : `of ${r.scope}`}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${r.percent}% ${r.scope}`}
                    onClick={() => save(settings.alertRules.filter((x) => !(x.scope === r.scope && x.percent === r.percent)))}
                    className="tap grid size-6 place-items-center rounded-full text-ink-3 hover:bg-bad/15 hover:text-bad"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </span>
              ))
            ) : (
              <Notice tone="warn">No levels set — you will not be alerted</Notice>
            )}
          </div>
          <form onSubmit={add} className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
            <Field label="Level" className="w-28">
              <div className="relative">
                <input className="field num pr-8" inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value.replace(/\D/g, ''))} />
                <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-ink-3">%</span>
              </div>
            </Field>
            {settings.trackBilling && (
              <Field label="Of" className="w-36">
                <select className="field" value={scope} onChange={(e) => setScope(e.target.value as AlertScope)}>
                  <option value="total">Total</option>
                  <option value="billed">Billed</option>
                  <option value="unbilled">Unbilled</option>
                </select>
              </Field>
            )}
            <Button type="submit" variant="secondary" icon={<Plus className="size-4" />}>
              Add level
            </Button>
            <span className="ml-auto hidden items-center gap-1 text-xs text-ink-3 sm:inline-flex">
              <CalendarRange className="size-3.5" /> Re-armed whenever the budget or levels change
            </span>
          </form>
        </>
      )}
    </section>
  )
}
