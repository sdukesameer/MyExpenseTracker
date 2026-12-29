import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CheckSquare, FileSpreadsheet, Search, SearchX, SlidersHorizontal, Tag, Trash2, X } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useBudgets, useDeleteMany, useExpenses, useTypes, useUpdateExpenses } from '@/lib/data'
import { confirmDialog } from '@/lib/confirm'
import { toast } from '@/lib/toast'
import { relativeDay, splitISO } from '@/lib/dates'
import { moneyShort } from '@/lib/money'
import { cn } from '@/lib/cn'
import type { Expense } from '@/lib/types'
import { Button, CategoryGlyph, Empty, IconButton, Money, Segmented } from '@/components/ui'
import { ExpenseRow } from '@/components/ExpenseRow'
import { PRESETS, applyFilters, filtersFromParams, filtersToParams, groupByDay, rangeOf, summarize, type Filters, type RangePreset } from '@/features/activity/filters'
import { highlighter } from '@/features/activity/highlight'
import { buildExportMatrix, exportFilename, writeXlsx } from '@/features/data/export'

const PAGE = 120

export default function Activity() {
  const { settings } = useAuth()
  const { expenses, isLoading } = useExpenses()
  const { names } = useTypes()
  const { budgetFor } = useBudgets()
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => filtersFromParams(params), [params])
  const [q, setQ] = useState(filters.q)
  const [limit, setLimit] = useState(PAGE)
  const [showFilters, setShowFilters] = useState(() => filters.types.length > 0 || filters.billing !== 'all' || filters.preset === 'custom')
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<Expense['id']>>(new Set())

  const update = (patch: Partial<Filters>) => {
    setParams(filtersToParams({ ...filters, ...patch }), { replace: true })
    setLimit(PAGE)
  }

  // The search box writes to the URL after a pause, not on every keystroke.
  useEffect(() => {
    if (q === filters.q) return
    const t = setTimeout(() => update({ q }), 200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  const rows = useMemo(() => applyFilters(expenses, filters, { trackBilling: settings.trackBilling }), [expenses, filters, settings.trackBilling])
  const sum = useMemo(() => summarize(rows), [rows])
  const groups = useMemo(() => groupByDay(rows.slice(0, limit)), [rows, limit])
  const hl = useMemo(() => highlighter(filters.q), [filters.q])
  const range = rangeOf(filters)
  const typeChoices = useMemo(() => [...new Set([...names, ...filters.types])], [names, filters.types])

  const toggleType = (t: string) => update({ types: filters.types.includes(t) ? filters.types.filter((x) => x !== t) : [...filters.types, t] })
  const activeCount = filters.types.length + (filters.billing !== 'all' ? 1 : 0)

  const exportThese = async () => {
    const saved = rows.filter((r) => !r.pending)
    if (!saved.length) return toast('Nothing to export for these filters', 'warning')
    const a = splitISO(range.from), b = splitISO(range.to)
    const budget = a && b && a.year === b.year && a.month === b.month ? budgetFor(a.year, a.month) : null
    try {
      await writeXlsx(
        buildExportMatrix(saved, { trackBilling: settings.trackBilling, from: range.from, to: range.to, budget }),
        exportFilename({
          from: range.from,
          to: range.to,
          typeLabel: filters.types.length === 1 ? filters.types[0] : filters.types.length ? 'selected-types' : undefined,
          billing: filters.billing,
          trackBilling: settings.trackBilling,
        }),
      )
      toast(`${saved.length} expenses exported`, 'success')
    } catch (e) {
      toast(`Export failed: ${(e as Error).message}`, 'error')
    }
  }

  const exitSelect = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const toggle = (id: Expense['id']) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  return (
    <div className="space-y-4">
      {/* -------- summary -------- */}
      <section className="card card-pad flex animate-rise flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex-1">
          <p className="text-xs font-medium text-ink-3">{PRESETS.find((p) => p.value === filters.preset)?.label}</p>
          <p className="font-display text-3xl font-medium">
            <Money value={sum.total} />
          </p>
        </div>
        <Stat label="Expenses" value={String(sum.count)} />
        <Stat label="Average" value={moneyShort(sum.average)} money />
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" icon={<CheckSquare className="size-4" />} onClick={() => (selecting ? exitSelect() : setSelecting(true))} disabled={!rows.length}>
            {selecting ? 'Done' : 'Select'}
          </Button>
          <Button variant="secondary" size="sm" icon={<FileSpreadsheet className="size-4" />} onClick={exportThese} disabled={!rows.length}>
            Export
          </Button>
        </div>
      </section>

      {/* -------- filters -------- */}
      <section className="space-y-3">
        <div className="flex gap-2">
          <label className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-3" />
            <input className="field pl-10" type="search" placeholder="Search expenses" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search expenses" />
          </label>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={cn('relative inline-flex items-center gap-2 rounded-2xl border px-3 text-sm font-medium', showFilters ? 'border-brand/50 bg-brand/15 text-brand-ink' : 'border-line bg-surface-2 text-ink-2')}
            aria-expanded={showFilters}
            aria-label={activeCount > 0 ? `Filters, ${activeCount} on` : 'Filters'}
          >
            <SlidersHorizontal className="size-4" />
            <span className="hidden sm:inline">Filters</span>
            {activeCount > 0 && <span className="grid size-5 place-items-center rounded-full bg-brand text-[11px] text-on-brand">{activeCount}</span>}
          </button>
        </div>
        <div className="rail -mx-4 px-4 md:mx-0 md:flex-wrap md:px-0" role="radiogroup" aria-label="Date range">
          {PRESETS.map((p) => (
            <button key={p.value} type="button" role="radio" aria-checked={filters.preset === p.value} className={cn('chip', filters.preset === p.value && 'chip-on')} onClick={() => update({ preset: p.value as RangePreset })}>
              {p.label}
            </button>
          ))}
        </div>
        {filters.preset === 'custom' && (
          <div className="flex animate-fade-in gap-2">
            <input className="field" type="date" aria-label="From" value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} />
            <input className="field" type="date" aria-label="To" value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} />
          </div>
        )}
        {showFilters && (
          <div className="card card-pad animate-fade-in space-y-4">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="label mb-0">Categories</p>
                {filters.types.length > 0 && (
                  <button type="button" className="text-xs font-medium text-brand-ink" onClick={() => update({ types: [] })}>
                    Clear
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {typeChoices.map((t) => (
                  <button key={t} type="button" aria-pressed={filters.types.includes(t)} className={cn('chip max-w-full', filters.types.includes(t) && 'chip-on')} onClick={() => toggleType(t)}>
                    <CategoryGlyph name={t} className="size-4" /> <span className="min-w-0 truncate">{t}</span>
                  </button>
                ))}
              </div>
            </div>
            {settings.trackBilling && (
              <div>
                <p className="label">Billing</p>
                <Segmented
                  value={filters.billing}
                  onChange={(v) => update({ billing: v })}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'billed', label: 'Billed' },
                    { value: 'unbilled', label: 'Unbilled' },
                  ]}
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* -------- list -------- */}
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton h-14" />
          ))}
        </div>
      ) : !rows.length ? (
        <div className="card">
          <Empty icon={<SearchX className="size-4.5" />} title="No expenses match" action={<Button variant="secondary" onClick={() => (setQ(''), setParams(new URLSearchParams(), { replace: true }))}>Reset filters</Button>}>
            Try a wider date range or fewer filters
          </Empty>
        </div>
      ) : (
        <section className="card overflow-clip px-2 pb-2" aria-label="Expenses">
          {groups.map((g) => (
            <div key={g.date}>
              <div className="sticky top-14 z-10 -mx-2 flex items-baseline justify-between border-b border-line bg-surface/90 px-5 pt-3 pb-2 backdrop-blur-md md:top-16">
                <span className="text-xs font-medium text-ink-2">{relativeDay(g.date)}</span>
                {g.rows.length > 1 && <Money value={g.total} className="text-xs font-medium text-ink-3" />}
              </div>
              <div className="space-y-0.5 pt-1">
                {g.rows.map((e) => (
                  <ExpenseRow key={e.id} expense={e} highlight={hl} selectable={selecting} selected={selected.has(e.id)} onSelect={() => toggle(e.id)} />
                ))}
              </div>
            </div>
          ))}
          {rows.length > limit && (
            <div className="p-3 text-center">
              <Button variant="secondary" onClick={() => setLimit((l) => l + PAGE)}>
                Show more · {rows.length - limit} left
              </Button>
            </div>
          )}
        </section>
      )}

      {selecting && <SelectionBar rows={rows} selected={selected} setSelected={setSelected} onDone={exitSelect} />}
    </div>
  )
}

function Stat({ label, value, money }: { label: string; value: string; money?: boolean }) {
  return (
    <div>
      <p className="text-xs font-medium text-ink-3">{label}</p>
      <p className={cn('num text-lg font-medium', money && 'money')}>{value}</p>
    </div>
  )
}

function SelectionBar({ rows, selected, setSelected, onDone }: { rows: Expense[]; selected: Set<Expense['id']>; setSelected: (s: Set<Expense['id']>) => void; onDone: () => void }) {
  const { settings } = useAuth()
  const { names } = useTypes()
  const del = useDeleteMany()
  const upd = useUpdateExpenses()
  const picked = rows.filter((r) => selected.has(r.id))
  const saved = picked.filter((r) => typeof r.id === 'number')
  const total = picked.reduce((s, r) => s + r.amount, 0)
  const all = picked.length === rows.length

  const patch = async (p: { type?: string; billed?: boolean }) => {
    if (!saved.length) return toast('Queued expenses can only be discarded until they sync', 'warning')
    await upd.mutateAsync(saved.map((r) => ({ id: r.id, patch: p })))
    onDone()
  }
  const remove = async () => {
    const ok = await confirmDialog({ title: `Delete ${picked.length} expense${picked.length === 1 ? '' : 's'}?`, message: `${moneyShort(total)} in total. You can undo straight after.`, confirmLabel: 'Delete', danger: true })
    if (!ok) return
    await del.mutateAsync(picked)
    onDone()
  }

  return (
    <div className="fixed inset-x-0 bottom-20 z-40 flex justify-center px-3 md:bottom-6 md:pl-64">
      <div className="flex w-full max-w-2xl animate-rise flex-wrap items-center gap-2 rounded-3xl border border-line-strong bg-surface-2/95 p-3 shadow-2xl backdrop-blur-xl">
        <IconButton label="Cancel selection" onClick={onDone} className="size-9">
          <X className="size-4.5" />
        </IconButton>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">{picked.length} selected</p>
          <p className="text-xs text-ink-3">
            <Money value={total} /> ·{' '}
            <button type="button" className="font-medium text-brand-ink" onClick={() => setSelected(all ? new Set() : new Set(rows.map((r) => r.id)))}>
              {all ? 'Select none' : `Select all ${rows.length}`}
            </button>
          </p>
        </div>
        <label className="relative max-w-full">
          <span className="sr-only">Change category</span>
          <Tag className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" />
          <select
            className="h-9 max-w-full rounded-2xl border border-line-strong bg-surface pr-2 pl-8 text-base font-medium md:text-sm"
            value=""
            disabled={!picked.length || upd.isPending}
            onChange={(e) => e.target.value && patch({ type: e.target.value })}
          >
            <option value="">Category…</option>
            {names.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        {settings.trackBilling && (
          <>
            <Button size="sm" variant="secondary" disabled={!picked.length} loading={upd.isPending} onClick={() => patch({ billed: true })}>
              Billed
            </Button>
            <Button size="sm" variant="secondary" disabled={!picked.length} onClick={() => patch({ billed: false })}>
              Unbilled
            </Button>
          </>
        )}
        <Button size="sm" variant="danger" icon={<Trash2 className="size-4" />} disabled={!picked.length} loading={del.isPending} onClick={remove}>
          Delete
        </Button>
      </div>
    </div>
  )
}

