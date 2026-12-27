import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, BarChart3, CornerDownLeft, ListOrdered, Plus, ScanLine, Search, Settings, Wallet } from 'lucide-react'
import { useExpenses } from '@/lib/data'
import { closeSearch, openAdd, openEdit, useUi } from '@/lib/ui-store'
import { relativeDay } from '@/lib/dates'
import { cn } from '@/lib/cn'
import type { Expense } from '@/lib/types'
import { CategoryIcon, Money, Sheet } from '@/components/ui'
import { matchesQuery } from './filters'
import { highlighter } from './highlight'

const SHOWN = 50

interface Item {
  key: string
  run: () => void
  render: (active: boolean) => ReactNode
}

/** Global search over every expense, plus quick actions. Ctrl+K or / (wired in Shell). */
export function SearchHost() {
  const { search } = useUi()
  return search ? <Palette /> : null
}

function Palette() {
  const navigate = useNavigate()
  const { expenses } = useExpenses()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  const term = q.trim()
  const matches = useMemo(() => (term ? expenses.filter((e) => matchesQuery(e, term)) : expenses.slice(0, 8)), [expenses, term])
  const total = useMemo(() => matches.reduce((s, e) => s + e.amount, 0), [matches])
  const hl = useMemo(() => highlighter(term), [term])

  const go = (fn: () => void) => () => {
    closeSearch()
    fn()
  }

  const actions: { label: string; icon: ReactNode; run: () => void; words: string }[] = [
    { label: 'Add an expense', icon: <Plus className="size-4" />, run: () => openAdd(), words: 'add new expense log' },
    { label: 'Scan a receipt', icon: <ScanLine className="size-4" />, run: () => openAdd({ scan: true }), words: 'scan receipt photo order' },
    { label: 'Activity', icon: <ListOrdered className="size-4" />, run: () => navigate('/activity'), words: 'activity list all expenses history' },
    { label: 'Budget', icon: <Wallet className="size-4" />, run: () => navigate('/budget'), words: 'budget limit alerts' },
    { label: 'Insights', icon: <BarChart3 className="size-4" />, run: () => navigate('/insights'), words: 'insights charts analytics trends' },
    { label: 'Settings', icon: <Settings className="size-4" />, run: () => navigate('/settings'), words: 'settings profile categories import export backup notifications' },
  ]
  const shownActions = term ? actions.filter((a) => a.words.includes(term.toLowerCase()) || a.label.toLowerCase().includes(term.toLowerCase())) : actions.slice(0, 2)

  const items: Item[] = [
    ...shownActions.map<Item>((a) => ({
      key: `a:${a.label}`,
      run: go(a.run),
      render: (on) => (
        <Row active={on} lead={<span className="grid size-10 place-items-center rounded-2xl border border-line bg-surface-2 text-ink-2">{a.icon}</span>}>
          <span className="flex-1 font-medium">{a.label}</span>
        </Row>
      ),
    })),
    ...matches.slice(0, SHOWN).map<Item>((e) => ({
      key: `e:${e.id}`,
      run: go(() => !e.pending && openEdit(e)),
      render: (on) => <ExpenseHit e={e} active={on} hl={hl} />,
    })),
  ]
  if (term && matches.length > SHOWN)
    items.push({
      key: 'more',
      run: go(() => navigate(`/activity?range=all&q=${encodeURIComponent(term)}`)),
      render: (on) => (
        <Row active={on} lead={<span className="grid size-10 place-items-center rounded-2xl bg-surface-3 text-ink-2"><ArrowRight className="size-4" /></span>}>
          <span className="flex-1 font-medium">See all {matches.length} in Activity</span>
        </Row>
      ),
    })

  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(items.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      items[active]?.run()
    }
  }

  const firstExpense = shownActions.length

  return (
    <Sheet open onClose={closeSearch} size="lg" dismissable instant>
      <div className="sticky top-0 z-10 -mx-5 -mt-1 border-b border-line bg-surface px-5 pb-3">
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-ink-3" />
          <input
            data-autofocus
            className="field h-12 pl-11 text-base"
            placeholder="Search notes, categories, amounts, dates…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              if (e.target.value.trim() !== term) setActive(0)
            }}
            onKeyDown={onKey}
            aria-label="Search"
            role="combobox"
            aria-expanded
            aria-controls="search-results"
            aria-activedescendant={items[active] ? `sr-${active}` : undefined}
          />
        </label>
        {term && (
          <p className="mt-2 text-xs text-ink-3" aria-live="polite">
            {matches.length ? (
              <>
                {matches.length} expense{matches.length === 1 ? '' : 's'} · <Money value={total} className="font-medium text-ink-2" />
              </>
            ) : (
              'No expenses match'
            )}
          </p>
        )}
      </div>
      <div ref={list} id="search-results" role="listbox" className="mt-2 space-y-0.5">
        {items.map((it, i) => (
          <div key={it.key}>
            {i === firstExpense && matches.length > 0 && <p className="px-2 pt-3 pb-1 text-xs font-medium text-ink-3">{term ? 'Expenses' : 'Recent'}</p>}
            <div id={`sr-${i}`} data-index={i} role="option" aria-selected={i === active} onMouseMove={() => setActive(i)} onClick={it.run}>
              {it.render(i === active)}
            </div>
          </div>
        ))}
        {term && !matches.length && !shownActions.length && <p className="py-10 text-center text-sm text-ink-3">Nothing found for “{term}”</p>}
      </div>
      <p className="mt-4 hidden items-center justify-center gap-3 text-[11px] text-ink-3 md:flex">
        <span>↑↓ to move</span>
        <span className="inline-flex items-center gap-1">
          <CornerDownLeft className="size-3" /> to open
        </span>
        <span>Esc to close</span>
      </p>
    </Sheet>
  )
}

function Row({ active, lead, children }: { active: boolean; lead: ReactNode; children: ReactNode }) {
  return <div className={cn('flex cursor-pointer items-center gap-3 rounded-2xl px-2 py-2 transition-colors', active && 'bg-surface-2')}>{lead}{children}</div>
}

function ExpenseHit({ e, active, hl }: { e: Expense; active: boolean; hl?: (t: string) => ReactNode }) {
  const h = (t: string) => (hl ? hl(t) : t)
  return (
    <Row active={active} lead={<CategoryIcon name={e.type} />}>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{h(e.note || e.type)}</span>
        <span className="block truncate text-xs text-ink-3">
          {h(e.type)} · {relativeDay(e.date)}
          {e.pending && ' · pending'}
        </span>
      </span>
      <Money value={e.amount} className="font-medium" />
    </Row>
  )
}
