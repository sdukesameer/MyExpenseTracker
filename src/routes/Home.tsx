import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownRight, ArrowRight, ArrowUpRight, Download, Plus, ReceiptText, Smartphone, Target, X } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useExpenses, useRecurring } from '@/lib/data'
import { useMonthStatus } from '@/lib/month'
import { addDaysISO, currentYM, MONTH_NAMES, monthLabel, relativeDay, todayISO, WEEKDAYS, weekdayOf } from '@/lib/dates'
import { moneyShort, pct } from '@/lib/money'
import { openAdd } from '@/lib/ui-store'
import { promptInstall, usePwa } from '@/lib/pwa'
import { readDevicePref, writeDevicePref } from '@/lib/settings'
import { cn } from '@/lib/cn'
import { BudgetBar, Button, CategoryIcon, Empty, LedgerCell, Money, Progress, SectionTitle } from '@/components/ui'
import { ExpenseRow } from '@/components/ExpenseRow'
import { QuickAddBar } from '@/features/entry/QuickAdd'
import { CaptureInbox } from '@/features/capture/CaptureInbox'
import { useCaptureSeen, useCaptured } from '@/features/capture/api'
import { QuietNotice } from '@/features/capture/QuietNotice'
import { RecurringDue } from '@/features/recurring/RecurringDue'
import { ComingUp, RecurringSuggestions } from '@/features/recurring/ComingUp'

export default function Home() {
  const today = todayISO()
  const settled = useNoticesSettled()
  return (
    <div className="space-y-5">
      <div className="animate-rise">
        <p className="text-sm text-ink-3">{WEEKDAYS[weekdayOf(today)]}, {Number(today.slice(8))} {MONTH_NAMES[Number(today.slice(5, 7)) - 1].slice(0, 3)}</p>
        <h2 className="text-2xl font-medium md:text-3xl">{monthLabel(currentYM())}</h2>
      </div>
      <MonthHero />
      <QuickAddBar />
      {settled ? (
        <>
          <QuietNotice />
          <CaptureInbox />
          <RecurringDue />
          <ComingUp />
          <RecurringSuggestions limit={1} />
          <InstallNudge />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Recent />
            <div className="space-y-5">
              <WeekStrip />
              <WhereItWent />
            </div>
          </div>
        </>
      ) : (
        <div className="skeleton h-[60dvh] rounded-4xl" />
      )}
    </div>
  )
}

/**
 * Whether the notices above the list are known. Any that came later would push
 * the list down under a finger, so the list waits for them, but not for long:
 * a slow or failed request must not hide expenses that are already here.
 */
function useNoticesSettled() {
  const expenses = useExpenses()
  const recurring = useRecurring()
  const captured = useCaptured()
  const seen = useCaptureSeen(captured.available)
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    if (expenses.isLoading) return
    const t = setTimeout(() => setWaited(true), 1500)
    return () => clearTimeout(t)
  }, [expenses.isLoading])
  return !expenses.isLoading && (waited || ![recurring, captured, seen].some((q) => q.isLoading))
}

/** Built like the card it turns into, so nothing below moves when the figures arrive. */
function HeroLoading({ billing }: { billing: boolean }) {
  const blank = (width: string, className?: string) => <span className={cn('skeleton inline-block', width, className)}>&nbsp;</span>
  return (
    <section className="passbook" aria-hidden>
      <div className="p-4 sm:p-5 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div>
            <p className="text-sm">{blank('w-32')}</p>
            <p className="mt-1 border-b-[3px] border-transparent pb-1">{blank('w-36', 'text-4xl leading-tight md:text-5xl')}</p>
          </div>
          <div className="w-full space-y-1 text-sm sm:w-auto">
            <p>{blank('w-44')}</p>
            <p>{blank('w-20')}</p>
          </div>
        </div>
        <div className="mt-5">
          <div className="py-1">
            <div className="skeleton h-3" />
          </div>
          <p className="mt-2 text-xs">{blank('w-28')}</p>
        </div>
      </div>
      <div className="rule-t grid grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="px-3 py-3 first:pl-4 md:px-5 md:first:pl-6">
            <p className="text-xs">{blank('w-14')}</p>
            <p className="mt-0.5 text-base max-[359px]:text-sm md:text-lg">{blank('w-16')}</p>
          </div>
        ))}
      </div>
      {billing && <p className="rule-t px-4 py-3 text-sm md:px-6">{blank('w-32')}</p>}
    </section>
  )
}

function MonthHero() {
  const { settings } = useAuth()
  const { status: s, isLoading } = useMonthStatus()
  const monthName = MONTH_NAMES[s.ym.month - 1]
  const delta = s.previousToDate > 0 ? ((s.total - s.previousToDate) / s.previousToDate) * 100 : null

  if (isLoading) return <HeroLoading billing={settings.trackBilling} />

  const days = s.elapsed + s.daysLeft
  return (
    <section className="passbook animate-rise" style={{ animationDelay: '20ms' }}>
      <div className="p-4 sm:p-5 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <p className="text-sm text-ink-2">Spent in {monthName}</p>
            <p className="ruled mt-1">
              <span className="money num text-4xl leading-tight font-medium md:text-5xl">{moneyShort(s.total)}</span>
            </p>
          </div>
          <div className="space-y-1 text-sm text-ink-3 sm:text-right">
            {delta !== null && (
              <p className={cn('inline-flex items-center gap-1', delta > 0 ? 'text-bad' : 'text-good')}>
                {delta > 0 ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />}
                {Math.abs(delta).toFixed(0)}% vs last month so far
              </p>
            )}
            <p>
              {s.count} expense{s.count === 1 ? '' : 's'}
            </p>
          </div>
        </div>
        {s.budget.set && (
          <div className="mt-5">
            <BudgetBar value={s.ratio} mark={s.elapsed / days} />
            <div className="mt-2 flex justify-between gap-3 text-xs text-ink-3">
              <span className="min-w-0 truncate">
                <span className="num text-ink">{Math.round(s.ratio * 100)}%</span> of <span className="money num">{moneyShort(s.budget.total)}</span>
              </span>
              <span className="num shrink-0">
                Day {s.elapsed} of {days}
              </span>
            </div>
          </div>
        )}
      </div>

      {s.budget.set ? (
        <div className="rule-t grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))]">
          <LedgerCell label={s.remaining >= 0 ? 'Left' : 'Over by'} value={Math.abs(s.remaining)} tone={s.remaining < 0 ? 'text-bad' : undefined} />
          <LedgerCell label="Per day left" value={s.perDayLeft} />
          <LedgerCell label="On pace for" value={s.projected} tone={s.projected > s.budget.total ? 'text-warn' : undefined} />
        </div>
      ) : (
        <Link to="/budget" className="rule-t flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2 md:px-6">
          <Target className="size-4.5 shrink-0 text-ink-2" />
          <span className="flex-1 text-sm">
            <span className="font-medium">Set a budget for {monthName}</span>
            <span className="block text-ink-3">See what is left per day and get an alert before you go over</span>
          </span>
          <ArrowRight className="size-4 text-ink-3" />
        </Link>
      )}

      {settings.trackBilling && s.total > 0 && (
        <div className="rule-t grid grid-cols-2 text-sm">
          <p className="flex flex-wrap justify-between gap-x-2 py-3 pr-3 pl-4 text-ink-3 md:pr-5 md:pl-6">
            Billed <span className="money num text-ink">{moneyShort(s.billed)}</span>
          </p>
          <p className="rule-l flex flex-wrap justify-between gap-x-2 py-3 pr-4 pl-3 text-ink-3 md:pr-6 md:pl-5">
            Unbilled <span className="money num text-ink">{moneyShort(s.unbilled)}</span>
          </p>
        </div>
      )}
    </section>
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
    <section className="card card-pad animate-rise" style={{ animationDelay: '60ms' }}>
      <SectionTitle
        action={
          <Link to="/activity" className="tap inline-flex items-center gap-1 text-sm font-medium text-brand-ink hover:underline">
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
        <Empty icon={<ReceiptText className="size-4.5" />} title="Nothing logged yet" action={<Button icon={<Plus className="size-4" />} onClick={() => openAdd()}>Add your first expense</Button>}>
          Type “450 lunch” in the box above, or tap the + button
        </Empty>
      ) : (
        <div className="-mx-2 space-y-3">
          {groups.map((g) => (
            <div key={g.date}>
              <div className="flex items-baseline justify-between px-3 pb-1">
                <span className="text-xs font-medium text-ink-3">{relativeDay(g.date)}</span>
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
    <section className="card card-pad animate-rise" style={{ animationDelay: '80ms' }}>
      <SectionTitle action={<Money value={week} className="text-sm font-medium text-ink-2" />}>Last 7 days</SectionTitle>
      <div className="flex h-32 items-end gap-2">
        {days.map((d) => (
          <div key={d.date} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2" title={`${relativeDay(d.date)}: ${moneyShort(d.total)}`}>
            <span className="money num text-[11px] whitespace-nowrap text-ink-3 opacity-0 transition group-hover:opacity-100">{d.total ? moneyShort(d.total) : ''}</span>
            <div
              className={cn('w-full rounded-md transition-colors', d.today ? 'bg-brand' : 'bg-surface-3 group-hover:bg-ink-3')}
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
  const { status: s } = useMonthStatus()
  const top = s.byType.slice(0, 6)
  return (
    <section className="card card-pad animate-rise" style={{ animationDelay: '100ms' }}>
      <SectionTitle
        action={
          <Link to="/insights" className="tap inline-flex items-center gap-1 text-sm font-medium text-brand-ink hover:underline">
            Insights <ArrowRight className="size-4" />
          </Link>
        }
      >
        Where it went
      </SectionTitle>
      {!top.length ? (
        <p className="py-6 text-center text-sm text-ink-3">Nothing this month yet</p>
      ) : (
        <div className="space-y-3">
          {top.map((t, i) => {
            const share = pct(t.amount, s.total)
            return (
              <div key={t.type} className="flex items-center gap-3">
                <CategoryIcon name={t.type} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="truncate font-medium">{t.type}</span>
                    <span className="shrink-0 text-ink-2">
                      <Money value={t.amount} className="font-medium text-ink" />
                      {t.limit ? <span className="money text-xs text-ink-3"> / {moneyShort(t.limit)}</span> : <span className="text-xs text-ink-3"> · {share.toFixed(0)}%</span>}
                    </span>
                  </div>
                  {t.limit ? (
                    <Progress label={`${t.type} budget used`} value={t.amount / t.limit} className="mt-2" height="h-1.5" />
                  ) : (
                    <div className="mt-2 h-1.5 overflow-hidden rounded-xs bg-surface-3">
                      <div className={cn('h-full', i ? 'bg-ink-3' : 'bg-brand')} style={{ width: `${share}%` }} />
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
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-surface-2 text-ink-2">
        <Smartphone className="size-4.5" />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-medium">Install the app</p>
        <p className="text-sm text-ink-3">
          {pwa.canInstall ? 'Opens full-screen from your home screen, works offline, and can notify you' : 'In Safari, tap Share → Add to Home Screen. Needed for notifications on iPhone.'}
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
