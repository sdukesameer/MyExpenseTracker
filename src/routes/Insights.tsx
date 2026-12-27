import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownRight, ArrowUpRight, BarChart3, CircleDot, Gauge, LineChart as LineIcon, PieChart, Receipt, Rows3, X } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useBudgets, useExpenses } from '@/lib/data'
import { compareYM, currentYM, formatDate, monthLabel, MONTH_NAMES, todayISO, todayParts, WEEKDAYS, type YearMonth } from '@/lib/dates'
import { moneyShort } from '@/lib/money'
import { categoryColors } from '@/lib/categories'
import { openEdit } from '@/lib/ui-store'
import { cn } from '@/lib/cn'
import { CategoryGlyph, CategoryIcon, Empty, Money, MonthNav, Segmented, SectionTitle } from '@/components/ui'
import {
  cumulativeByDate,
  earliestMonth,
  filterRange,
  heatLevel,
  monthInsights,
  monthlyTrend,
  presetRange,
  totalsByType,
  velocity,
  weekdayPattern,
  type RangePreset,
} from '@/features/insights/compute'
import { BarChart, BubbleChart, Donut, HBars, Heatmap, heatShade, Legend, LineChart } from '@/features/insights/charts'

const BRAND = 'var(--color-brand)'
/** Everything beside the one bar or line that matters. */
const QUIET = 'color-mix(in oklab, var(--color-ink-3) 70%, var(--color-surface))'
const half = (c: string) => `color-mix(in oklab, ${c} 45%, var(--color-surface))`
const MUTED = 'var(--color-ink-3)'

export default function Insights() {
  const { expenses, isLoading } = useExpenses()
  const now = currentYM()
  const [ym, setYm] = useState<YearMonth>(now)
  const min = useMemo(() => earliestMonth(expenses) ?? now, [expenses]) // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading)
    return (
      <div className="grid gap-4 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-28 rounded-3xl" />
        ))}
        <div className="skeleton h-80 rounded-3xl md:col-span-4" />
      </div>
    )
  if (!expenses.length)
    return (
      <div className="card">
        <Empty icon={<BarChart3 className="size-4.5" />} title="Insights appear once you log a few expenses">
          Charts, trends and your daily pattern are built from your own history
        </Empty>
      </div>
    )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-3">Everything below is for the month you pick, except the trend</p>
        <MonthNav value={ym} onChange={setYm} min={min} max={now} />
      </div>
      <MonthView ym={ym} onPickMonth={setYm} min={min} />
      <Explorer />
    </div>
  )
}

/* ------------------------------ the month -------------------------------- */

function MonthView({ ym, onPickMonth, min }: { ym: YearMonth; onPickMonth: (ym: YearMonth) => void; min: YearMonth }) {
  const { settings } = useAuth()
  const { expenses } = useExpenses()
  const { budgetFor } = useBudgets()
  const [focus, setFocus] = useState<string | null>(null)
  const now = currentYM()
  const today = todayParts()

  const scoped = useMemo(() => (focus ? expenses.filter((e) => e.type === focus) : expenses), [expenses, focus])
  const m = useMemo(() => monthInsights(scoped, ym), [scoped, ym])
  const whole = useMemo(() => (focus ? monthInsights(expenses, ym) : m), [expenses, ym, focus, m])
  const trend = useMemo(() => monthlyTrend(expenses, ym, 12), [expenses, ym])
  const pace = useMemo(() => velocity(expenses), [expenses])
  const weekdays = useMemo(() => {
    const last = m.isCurrent ? todayISO() : `${ym.year}-${String(ym.month).padStart(2, '0')}-${String(m.daily.length).padStart(2, '0')}`
    return weekdayPattern(scopedMonth(scoped, ym), `${ym.year}-${String(ym.month).padStart(2, '0')}-01`, last)
  }, [scoped, ym, m])

  const budget = budgetFor(ym.year, ym.month)
  const budgetTotal = budget ? budget.monthly_billed_budget + budget.monthly_unbilled_budget : 0
  const color = useMemo(() => categoryColors(expenses.map((e) => e.type), settings.typeColors), [expenses, settings.typeColors])
  const wide = window.matchMedia('(min-width: 1024px)').matches
  const name = MONTH_NAMES[ym.month - 1]
  const prevName = MONTH_NAMES[(ym.month + 10) % 12]
  const maxDay = Math.max(0, ...m.daily)
  const daysWithSpend = m.daily.filter((v, i) => v > 0 && (!m.isCurrent || i < today.day)).length
  const elapsed = m.isCurrent ? today.day : m.daily.length

  return (
    <>
      {focus && (
        <div className="flex animate-fade-in items-center gap-2 rounded-2xl border border-brand/30 bg-brand/10 px-3 py-2 text-sm">
          <CategoryIcon name={focus} size="sm" />
          Showing <strong>{focus}</strong> only
          <button type="button" onClick={() => setFocus(null)} className="ml-auto inline-flex items-center gap-1 rounded-xl px-2 py-1 font-medium text-brand-ink hover:bg-brand/15">
            <X className="size-4" /> Clear
          </button>
        </div>
      )}

      {/* KPI tiles */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(max(8rem,40%),1fr))] gap-3 lg:grid-cols-4">
        <Kpi
          label={`Spent in ${name.slice(0, 3)}`}
          value={m.total}
          accent
          foot={
            m.change === null ? (
              <>Nothing in {prevName} to compare</>
            ) : (
              <span className={cn('font-medium', m.change > 0 ? 'text-bad' : 'text-good')}>
                {m.change > 0 ? <ArrowUpRight className="mr-0.5 inline size-3.5" /> : <ArrowDownRight className="mr-0.5 inline size-3.5" />}
                {Math.abs(m.change).toFixed(0)}% vs {prevName} ({moneyShort(m.previousTotal)})
              </span>
            )
          }
        />
        <Kpi label="Daily average" value={m.dailyAverage} foot={`over ${elapsed} day${elapsed === 1 ? '' : 's'} · ${daysWithSpend} with spending`} />
        <Kpi
          label={m.isCurrent ? 'On pace for' : 'Month total'}
          value={m.projected}
          foot={budgetTotal && !focus ? (m.projected > budgetTotal ? `${moneyShort(m.projected - budgetTotal)} over budget` : `${moneyShort(budgetTotal - m.projected)} under budget`) : m.isCurrent ? 'if the pace holds' : 'final'}
          tone={budgetTotal && !focus && m.projected > budgetTotal ? 'text-bad' : undefined}
        />
        <Kpi label="Per expense" value={m.avgPerTxn} foot={`${m.count} expense${m.count === 1 ? '' : 's'}${m.highest ? ` · max ${moneyShort(m.highest.amount)}` : ''}`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        {/* Category donut */}
        <Card title="By category" subtitle="Tap a category to focus the page on it">
          {whole.byType.length ? (
            <div className="flex flex-col items-center gap-5 sm:flex-row lg:flex-col 2xl:flex-row">
              <Donut
                data={whole.byType.map((t) => ({ label: t.type, value: t.amount, color: color(t.type), icon: <CategoryGlyph name={t.type} /> }))}
                active={focus}
                onSelect={setFocus}
                size={196}
                center={
                  <div>
                    <p className="text-xs text-ink-3">{whole.byType.length === 1 ? '1 category' : `${whole.byType.length} categories`}</p>
                    <p className="money num font-display text-xl font-medium">{moneyShort(whole.total)}</p>
                  </div>
                }
              />
              <ul className="w-full min-w-0 flex-1 space-y-1">
                {whole.byType.slice(0, 8).map((t) => (
                  <li key={t.type}>
                    <button
                      type="button"
                      onClick={() => setFocus(focus === t.type ? null : t.type)}
                      className={cn('flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm transition hover:bg-surface-2', focus && focus !== t.type && 'opacity-45', focus === t.type && 'bg-surface-2')}
                    >
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: color(t.type) }} />
                      <span className="min-w-0 flex-1 truncate">{t.type}</span>
                      <span className="text-xs text-ink-3">{t.amount / whole.total < 0.005 ? '<1' : ((t.amount / whole.total) * 100).toFixed(0)}%</span>
                      <Money value={t.amount} className="min-w-20 shrink-0 text-right font-medium" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-ink-3">Nothing in {name}</p>
          )}
        </Card>

        {/* Cumulative */}
        <Card
          title="How the month built up"
          subtitle={`Running total by day${focus ? ` · ${focus}` : ''}`}
          action={
            <Legend
              items={[
                { label: name, color: BRAND },
                { label: prevName, color: MUTED, dashed: true },
                ...(budgetTotal && !focus ? [{ label: 'Budget', color: 'var(--color-bad)', dashed: true }] : []),
              ]}
            />
          }
        >
          <LineChart
            labels={m.cumulative.map((_, i) => `${i + 1} ${name.slice(0, 3)}`)}
            series={[
              { label: prevName, values: m.previousCumulative.slice(0, m.cumulative.length), color: MUTED, dashed: true },
              { label: name, values: m.cumulative, color: BRAND, fill: true },
            ]}
            reference={budgetTotal && !focus ? { value: budgetTotal, label: `Budget ${moneyShort(budgetTotal)}` } : null}
            height={wide ? 460 : 260}
          />
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card
          title="Last 12 months"
          subtitle="Tap a month to open it"
          action={settings.trackBilling ? <Legend items={[{ label: 'Unbilled', color: BRAND }, { label: 'Billed', color: half(BRAND) }]} /> : undefined}
        >
          <BarChart
            height={wide ? 320 : 240}
            data={trend.map((t) => ({
              label: MONTH_NAMES[t.ym.month - 1].slice(0, 3),
              title: monthLabel(t.ym),
              highlight: compareYM(t.ym, ym) === 0 ? true : false,
              segments: settings.trackBilling
                ? [
                    { value: t.unbilled, color: compareYM(t.ym, ym) === 0 ? BRAND : QUIET, label: 'Unbilled' },
                    { value: t.billed, color: half(compareYM(t.ym, ym) === 0 ? BRAND : QUIET), label: 'Billed' },
                  ]
                : [{ value: t.total, color: compareYM(t.ym, ym) === 0 ? BRAND : QUIET }],
            }))}
            onSelect={(i) => {
              const t = trend[i].ym
              if (compareYM(t, min) >= 0 && compareYM(t, now) <= 0) onPickMonth(t)
            }}
          />
        </Card>

        <Card title="Daily calendar" subtitle={'Stronger pink is more. Empty squares are days with nothing logged.'}>
          <Heatmap
            year={ym.year}
            month={ym.month}
            daily={m.daily}
            levelOf={(v) => heatLevel(v, maxDay)}
            isFuture={(d) => m.isCurrent && d > today.day}
            isToday={(d) => m.isCurrent && d === today.day}
          />
          <div className="mt-3 flex items-center justify-between text-xs text-ink-3">
            <span>
              {daysWithSpend} of {elapsed} days logged
            </span>
            <span className="flex items-center gap-1">
              Less
              {[0.15, 0.4, 0.7, 1].map((l) => (
                <span key={l} className="size-3 rounded" style={{ background: heatShade(l) }} />
              ))}
              More
            </span>
          </div>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Your week" subtitle="Average spend on each weekday this month">
          <BarChart
            height={200}
            data={weekdays.map((w) => ({
              label: WEEKDAYS[w.day],
              title: `${WEEKDAYS[w.day]} average`,
              highlight: w.average === Math.max(...weekdays.map((x) => x.average)) && w.average > 0,
              segments: [{ value: Math.round(w.average), color: w.average === Math.max(...weekdays.map((x) => x.average)) ? BRAND : QUIET }],
            }))}
          />
        </Card>
        <Card title="Pace check" subtitle={`Spent by day ${today.day}, in each of the last six months`}>
          <BarChart
            height={200}
            data={pace.map((p, i) => ({
              label: MONTH_NAMES[p.ym.month - 1].slice(0, 3),
              title: `${monthLabel(p.ym)} by day ${today.day}`,
              highlight: i === pace.length - 1,
              segments: [{ value: p.total, color: i === pace.length - 1 ? BRAND : QUIET }],
            }))}
          />
          <PaceNote pace={pace.map((p) => p.total)} />
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="What you spent on" subtitle="Your notes, grouped and ranked">
          {m.topNotes.length ? (
            <HBars data={m.topNotes.map((n) => ({ label: n.note, value: n.amount, icon: <CategoryGlyph name={n.type} className="size-4" />, sub: n.count > 1 ? `×${n.count}` : undefined }))} />
          ) : (
            <p className="py-8 text-center text-sm text-ink-3">Nothing here</p>
          )}
        </Card>
        <Card title="Biggest expenses" subtitle={m.lowest ? `Smallest: ${moneyShort(m.lowest.amount)} · ${m.lowest.note || m.lowest.type}` : undefined}>
          {m.biggest.length ? (
            <ul className="-mx-2 space-y-0.5">
              {m.biggest.map((e, i) => (
                <li key={e.id}>
                  <button type="button" onClick={() => !e.pending && openEdit(e)} className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-surface-2">
                    <span className="w-4 text-center text-xs font-medium text-ink-3">{i + 1}</span>
                    <CategoryIcon name={e.type} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{e.note || e.type}</span>
                      <span className="block text-xs wrap-anywhere text-ink-3">
                        {e.type} · {formatDate(e.date)}
                      </span>
                    </span>
                    <Money value={e.amount} className="font-medium" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-ink-3">Nothing here</p>
          )}
        </Card>
      </div>
    </>
  )
}

function scopedMonth<T extends { date: string }>(list: T[], ym: YearMonth): T[] {
  const key = `${ym.year}-${String(ym.month).padStart(2, '0')}`
  return list.filter((e) => e.date.startsWith(key))
}

function PaceNote({ pace }: { pace: number[] }) {
  const current = pace[pace.length - 1]
  const past = pace.slice(0, -1).filter((v) => v > 0)
  if (!past.length) return null
  const avg = past.reduce((a, b) => a + b, 0) / past.length
  const diff = avg ? ((current - avg) / avg) * 100 : 0
  return (
    <p className="mt-3 flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-xs text-ink-2">
      <Gauge className="size-4 shrink-0 text-brand-ink" />
      <span className="min-w-0">
      {Math.abs(diff) < 5 ? (
        <>Right on your usual pace.</>
      ) : diff > 0 ? (
        <>
          <strong className="text-bad">{diff.toFixed(0)}% faster</strong> than your usual by this day ({moneyShort(avg)}).
        </>
      ) : (
        <>
          <strong className="text-good">{Math.abs(diff).toFixed(0)}% slower</strong> than your usual by this day ({moneyShort(avg)}).
        </>
      )}
      </span>
    </p>
  )
}

/* ------------------------------- explorer -------------------------------- */

type ChartKind = 'donut' | 'bars' | 'hbars' | 'line' | 'bubble'
const PRESETS: { value: RangePreset; label: string }[] = [
  { value: 'this-month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: 'last-30', label: '30 days' },
  { value: 'last-90', label: '90 days' },
  { value: 'this-year', label: 'This year' },
  { value: 'all', label: 'All time' },
]

function Explorer() {
  const { settings } = useAuth()
  const { expenses } = useExpenses()
  const [preset, setPreset] = useState<RangePreset>('last-90')
  const [range, setRange] = useState(() => presetRange('last-90'))
  const [types, setTypes] = useState<string[]>([])
  const [billing, setBilling] = useState<'all' | 'billed' | 'unbilled'>('all')
  const [kind, setKind] = useState<ChartKind>('donut')

  const allTypes = useMemo(() => totalsByType(expenses).map((t) => t.type), [expenses])
  const list = useMemo(
    () => filterRange(expenses, { ...range, types, billing: settings.trackBilling ? billing : 'all' }),
    [expenses, range, types, billing, settings.trackBilling],
  )
  const byType = useMemo(() => totalsByType(list), [list])
  const total = list.reduce((a, e) => a + e.amount, 0)
  const color = useMemo(() => categoryColors(expenses.map((e) => e.type), settings.typeColors), [expenses, settings.typeColors])
  const pick = (p: RangePreset) => {
    setPreset(p)
    setRange(presetRange(p))
  }
  const toggleType = (t: string) => setTypes((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]))

  let chart: ReactNode
  if (!list.length) chart = <p className="py-16 text-center text-sm text-ink-3">No expenses match these filters</p>
  else if (kind === 'donut')
    chart = (
      <div className="flex justify-center py-2">
        <Donut
          data={byType.map((t) => ({ label: t.type, value: t.amount, color: color(t.type), icon: <CategoryGlyph name={t.type} /> }))}
          size={240}
          thickness={30}
          center={
            <div>
              <p className="text-xs text-ink-3">{list.length === 1 ? '1 expense' : `${list.length} expenses`}</p>
              <p className="money num font-display text-2xl font-medium">{moneyShort(total)}</p>
            </div>
          }
        />
      </div>
    )
  else if (kind === 'bars')
    chart = <BarChart height={260} data={byType.map((t, i) => ({ label: t.type.slice(0, 8), title: t.type, segments: [{ value: t.amount, color: i ? QUIET : BRAND }] }))} />
  else if (kind === 'hbars') chart = <HBars data={byType.map((t) => ({ label: t.type, value: t.amount, icon: <CategoryGlyph name={t.type} />, sub: `×${t.count}` }))} />
  else if (kind === 'line') {
    const pts = cumulativeByDate(list)
    chart = <LineChart height={260} labels={pts.map((p) => formatDate(p.date))} series={[{ label: 'Running total', values: pts.map((p) => p.value), color: BRAND, fill: true }]} xTick={(l) => l.split(' ').slice(0, 2).join(' ')} />
  } else chart = <BubbleChart data={byType.map((t) => ({ label: t.type, count: t.count, total: t.amount, average: t.amount / t.count, color: color(t.type) }))} />

  return (
    <Card title="Explore" subtitle="Any range, any categories">
      <div className="space-y-3">
        <div className="rail -mx-1 px-1">
          {PRESETS.map((p) => (
            <button key={p.value} type="button" className={cn('chip', preset === p.value && 'chip-on')} onClick={() => pick(p.value)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-[1_1_9rem]">
            <span className="label">From</span>
            <input type="date" className="field" value={range.start} max={range.end || todayISO()} onChange={(e) => (setPreset('custom'), setRange({ ...range, start: e.target.value }))} />
          </label>
          <label className="min-w-0 flex-[1_1_9rem]">
            <span className="label">To</span>
            <input type="date" className="field" value={range.end} min={range.start} onChange={(e) => (setPreset('custom'), setRange({ ...range, end: e.target.value }))} />
          </label>
          {settings.trackBilling && (
            <Segmented
              value={billing}
              onChange={setBilling}
              options={[
                { value: 'all', label: 'All' },
                { value: 'billed', label: 'Billed' },
                { value: 'unbilled', label: 'Unbilled' },
              ]}
            />
          )}
        </div>
        <div className="rail -mx-1 px-1">
          <button type="button" className={cn('chip', !types.length && 'chip-on')} onClick={() => setTypes([])}>
            All categories
          </button>
          {allTypes.map((t) => (
            <button key={t} type="button" className={cn('chip', types.includes(t) && 'chip-on')} onClick={() => toggleType(t)}>
              <CategoryGlyph name={t} className="size-4" /> {t}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Stat label="Total" value={<Money value={total} />} />
          <Stat label="Expenses" value={list.length} />
          <Stat label="Average" value={<Money value={list.length ? total / list.length : 0} />} />
        </div>
        <Segmented
          value={kind}
          onChange={setKind}
          size="sm"
          options={[
            { value: 'donut', label: <PieChart className="size-4" />, name: 'Doughnut' },
            { value: 'bars', label: <BarChart3 className="size-4" />, name: 'Bars' },
            { value: 'hbars', label: <Rows3 className="size-4" />, name: 'Horizontal bars' },
            { value: 'line', label: <LineIcon className="size-4" />, name: 'Running total' },
            { value: 'bubble', label: <CircleDot className="size-4" />, name: 'Bubbles' },
          ]}
        />
      </div>
      <div className="mt-4">{chart}</div>
      {list.length > 0 && (
        <p className="mt-4 text-right text-sm">
          <Link to="/activity" className="tap inline-flex items-center gap-1 font-medium text-brand-ink hover:underline">
            <Receipt className="size-4" /> See the expenses in Activity
          </Link>
        </p>
      )}
    </Card>
  )
}

/* -------------------------------- pieces --------------------------------- */

function Card({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card card-pad min-w-0 animate-rise">
      <SectionTitle action={action} className="mb-1 flex-wrap">
        {title}
      </SectionTitle>
      {subtitle && <p className="-mt-0.5 mb-4 text-xs text-ink-3">{subtitle}</p>}
      {!subtitle && <div className="mb-3" />}
      {children}
    </section>
  )
}

function Kpi({ label, value, foot, accent, tone }: { label: string; value: number; foot?: ReactNode; accent?: boolean; tone?: string }) {
  return (
    <div className="card min-w-0 p-4">
      <p className="truncate text-sm text-ink-3">{label}</p>
      <p className={cn('mt-1 truncate', accent && 'pb-0.5', tone)}>
        <span className={cn(accent && 'ruled max-w-full truncate')}>
          <span className={cn('money num font-medium', moneyShort(value).length > 9 ? 'text-xl max-[359px]:text-lg md:text-2xl' : 'text-2xl max-[359px]:text-xl md:text-[28px]')}>{moneyShort(value)}</span>
        </span>
      </p>
      {foot && <p className="mt-1 text-xs leading-snug text-ink-3">{foot}</p>}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-medium text-ink-3">{label}</p>
      <p className="num text-lg font-medium">{value}</p>
    </div>
  )
}
