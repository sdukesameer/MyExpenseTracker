import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownRight, ArrowRight, ArrowUpRight, Download, Plus, Smartphone, Target, X } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useExpenses } from '@/lib/data'
import { useMonthStatus } from '@/lib/month'
import { addDaysISO, istHour, MONTH_NAMES, relativeDay, todayISO, WEEKDAYS, weekdayOf } from '@/lib/dates'
import { moneyShort, pct } from '@/lib/money'
import { categoryColor } from '@/lib/categories'
import { openAdd } from '@/lib/ui-store'
import { promptInstall, usePwa } from '@/lib/pwa'
import { readDevicePref, writeDevicePref } from '@/lib/settings'
import { cn } from '@/lib/cn'
import { Button, CategoryIcon, Empty, Money, Progress, Ring, SectionTitle } from '@/components/ui'
import { ExpenseRow } from '@/components/ExpenseRow'
import { QuickAddBar } from '@/features/entry/QuickAdd'
import { CaptureInbox } from '@/features/capture/CaptureInbox'
import { QuietNotice } from '@/features/capture/QuietNotice'
import { RecurringDue } from '@/features/recurring/RecurringDue'
import { ComingUp, RecurringSuggestions } from '@/features/recurring/ComingUp'

export default function Home() {
  const { displayName } = useAuth()
  const hour = istHour()
  const greeting = hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  return (
    <div className="space-y-5">
      <div className="animate-rise">
        <p className="text-sm text-ink-3">{relativeDay(todayISO())}, {todayISO().slice(8).replace(/^0/, '')} {MONTH_NAMES[Number(todayISO().slice(5, 7)) - 1]}</p>
        <h2 className="font-display text-2xl font-semibold md:text-3xl">
          {greeting}, {displayName.split(' ')[0]}
        </h2>
      </div>
      <MonthHero />
      <QuickAddBar />
      <QuietNotice />
      <CaptureInbox />
      <RecurringDue />
      <ComingUp />
      <RecurringSuggestions limit={1} />
      <InstallNudge />
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Recent />
        <div className="space-y-5">
          <WeekStrip />
          <WhereItWent />
        </div>
      </div>
    </div>
  )
}

function MonthHero() {
  const { settings } = useAuth()
  const { status: s, isLoading } = useMonthStatus()
  const monthName = MONTH_NAMES[s.ym.month - 1]
  const delta = s.previousToDate > 0 ? ((s.total - s.previousToDate) / s.previousToDate) * 100 : null

  if (isLoading) return <div className="skeleton h-56 rounded-[28px]" />

  return (
    <section className="aurora animate-rise rounded-[28px] p-5 shadow-2xl shadow-brand/20 md:p-7" style={{ animationDelay: '60ms' }}>
      <div className="flex items-start gap-5">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-white/70">Spent in {monthName}</p>
          <p className="money num mt-1 font-display text-4xl font-semibold tracking-tight md:text-5xl">{moneyShort(s.total)}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            {delta !== null && (
              <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold', delta > 0 ? 'bg-rose-400/20 text-rose-100' : 'bg-emerald-400/20 text-emerald-100')}>
                {delta > 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
                {Math.abs(delta).toFixed(0)}% vs last month so far
              </span>
            )}
            <span className="text-white/60">
              {s.count} expense{s.count === 1 ? '' : 's'} · {s.daysLeft} day{s.daysLeft === 1 ? '' : 's'} left
            </span>
          </div>
        </div>
        {s.budget.set && (
          <Ring value={s.ratio} size={104} stroke={10} track="rgb(255 255 255 / 0.15)">
            <div>
              <p className="num text-xl font-bold">{Math.round(s.ratio * 100)}%</p>
              <p className="text-[10px] font-medium tracking-wide text-white/60 uppercase">of budget</p>
            </div>
          </Ring>
        )}
      </div>

      {s.budget.set ? (
        <div className="mt-5 grid grid-cols-3 gap-2 rounded-2xl bg-black/15 p-3 ring-1 ring-white/10 backdrop-blur-sm">
          <HeroStat label={s.remaining >= 0 ? 'Left' : 'Over by'} value={Math.abs(s.remaining)} tone={s.remaining < 0 ? 'text-rose-200' : undefined} />
          <HeroStat label="Per day left" value={s.perDayLeft} />
          <HeroStat label="On pace for" value={s.projected} tone={s.projected > s.budget.total ? 'text-amber-200' : undefined} />
        </div>
      ) : (
        <Link to="/budget" className="mt-5 flex items-center gap-3 rounded-2xl bg-white/10 p-3 ring-1 ring-white/15 transition hover:bg-white/15">
          <Target className="size-5" />
          <span className="flex-1 text-sm">
            <strong>Set a budget for {monthName}</strong>
            <span className="block text-white/65">See what is left per day and get an alert before you go over.</span>
          </span>
          <ArrowRight className="size-4" />
        </Link>
      )}

      {settings.trackBilling && s.total > 0 && (
        <div className="mt-3 flex gap-2 text-xs">
          <span className="rounded-full bg-white/10 px-2.5 py-1">
            Billed <span className="money num font-semibold">{moneyShort(s.billed)}</span>
          </span>
          <span className="rounded-full bg-white/10 px-2.5 py-1">
            Unbilled <span className="money num font-semibold">{moneyShort(s.unbilled)}</span>
          </span>
        </div>
      )}
    </section>
  )
}

function HeroStat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[11px] font-medium tracking-wide text-white/60 uppercase">{label}</p>
      <p className={cn('money num truncate text-base font-semibold md:text-lg', tone)}>{moneyShort(value)}</p>
    </div>
  )
}

function Recent() {
  const { expenses, isLoading } = useExpenses()
  const groups = useMemo(() => {
    const out: { date: string; total: number; rows: typeof expenses }[] = []
    for (const e of expenses.slice(0, 12)) {
      const g = out[out.length - 1]
      if (g && g.date === e.date) {
        g.rows.push(e)
        g.total += e.amount
      } else out.push({ date: e.date, total: e.amount, rows: [e] })
    }
    return out
  }, [expenses])

  return (
    <section className="card card-pad animate-rise" style={{ animationDelay: '120ms' }}>
      <SectionTitle
        action={
          <Link to="/activity" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-ink hover:underline">
            See all <ArrowRight className="size-4" />
          </Link>
        }
      >
        Recent
      </SectionTitle>
      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-14" />
          ))}
        </div>
      ) : !expenses.length ? (
        <Empty icon="🧾" title="Nothing logged yet" action={<Button icon={<Plus className="size-4" />} onClick={() => openAdd()}>Add your first expense</Button>}>
          Type “450 lunch” in the box above, or tap the + button.
        </Empty>
      ) : (
        <div className="-mx-2 space-y-3">
          {groups.map((g) => (
            <div key={g.date}>
              <div className="flex items-baseline justify-between px-3 pb-1">
                <span className="text-xs font-semibold tracking-wide text-ink-3 uppercase">{relativeDay(g.date)}</span>
                <Money value={g.total} className="text-xs text-ink-3" />
              </div>
              <div className="space-y-0.5">
                {g.rows.map((e) => (
                  <ExpenseRow key={e.id} expense={e} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function WeekStrip() {
  const { expenses } = useExpenses()
  const days = useMemo(() => {
    const today = todayISO()
    const list = Array.from({ length: 7 }, (_, i) => addDaysISO(today, i - 6))
    const totals = new Map(list.map((d) => [d, 0]))
    for (const e of expenses) if (totals.has(e.date)) totals.set(e.date, totals.get(e.date)! + e.amount)
    return list.map((d) => ({ date: d, total: totals.get(d)!, today: d === today }))
  }, [expenses])
  const max = Math.max(1, ...days.map((d) => d.total))
  const week = days.reduce((a, d) => a + d.total, 0)
  return (
    <section className="card card-pad animate-rise" style={{ animationDelay: '160ms' }}>
      <SectionTitle action={<Money value={week} className="text-sm font-semibold text-ink-2" />}>Last 7 days</SectionTitle>
      <div className="flex h-32 items-end gap-2">
        {days.map((d) => (
          <div key={d.date} className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5" title={`${relativeDay(d.date)}: ${moneyShort(d.total)}`}>
            <span className="money num text-[10px] text-ink-3 opacity-0 transition group-hover:opacity-100">{d.total ? moneyShort(d.total) : ''}</span>
            <div
              className={cn('w-full rounded-lg transition-[height] duration-700', d.today ? 'bg-gradient-to-t from-brand to-brand-2' : 'bg-surface-3 group-hover:bg-brand/40')}
              style={{ height: `${Math.max(4, (d.total / max) * 100)}%` }}
            />
            <span className={cn('text-[11px] font-medium', d.today ? 'text-brand-ink' : 'text-ink-3')}>{WEEKDAYS[weekdayOf(d.date)].slice(0, 2)}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

function WhereItWent() {
  const { settings } = useAuth()
  const { status: s } = useMonthStatus()
  const top = s.byType.slice(0, 6)
  return (
    <section className="card card-pad animate-rise" style={{ animationDelay: '200ms' }}>
      <SectionTitle
        action={
          <Link to="/insights" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-ink hover:underline">
            Insights <ArrowRight className="size-4" />
          </Link>
        }
      >
        Where it went
      </SectionTitle>
      {!top.length ? (
        <p className="py-6 text-center text-sm text-ink-3">Nothing this month yet.</p>
      ) : (
        <div className="space-y-3.5">
          {top.map((t) => {
            const color = categoryColor(t.type, settings.typeColors)
            const share = pct(t.amount, s.total)
            return (
              <div key={t.type} className="flex items-center gap-3">
                <CategoryIcon name={t.type} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="truncate font-medium">{t.type}</span>
                    <span className="shrink-0 text-ink-2">
                      <Money value={t.amount} className="font-semibold text-ink" />
                      {t.limit ? <span className="money text-xs text-ink-3"> / {moneyShort(t.limit)}</span> : <span className="text-xs text-ink-3"> · {share.toFixed(0)}%</span>}
                    </span>
                  </div>
                  {t.limit ? (
                    <Progress value={t.amount / t.limit} className="mt-1.5" height="h-1.5" />
                  ) : (
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <div className="h-full rounded-full" style={{ width: `${share}%`, background: color }} />
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function InstallNudge() {
  const pwa = usePwa()
  const [hidden, setHidden] = useState(() => readDevicePref('installNudgeHidden', false))
  if (pwa.installed || hidden || (!pwa.canInstall && !pwa.isIOS)) return null
  const hide = () => {
    writeDevicePref('installNudgeHidden', true)
    setHidden(true)
  }
  return (
    <section className="card flex animate-rise flex-wrap items-center gap-x-4 gap-y-3 p-4">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand to-brand-2 text-white">
        <Smartphone className="size-6" />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-semibold">Install the app</p>
        <p className="text-sm text-ink-3">
          {pwa.canInstall ? 'Opens full-screen from your home screen, works offline, and can notify you.' : 'In Safari, tap Share → Add to Home Screen. Needed for notifications on iPhone.'}
        </p>
      </div>
      {pwa.canInstall && (
        <Button size="sm" icon={<Download className="size-4" />} onClick={() => promptInstall().then((ok) => ok && hide())}>
          Install
        </Button>
      )}
      <button type="button" aria-label="Dismiss" onClick={hide} className="text-ink-3 hover:text-ink">
        <X className="size-4" />
      </button>
    </section>
  )
}
