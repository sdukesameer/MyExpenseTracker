import { useRef, useState, type RefObject } from 'react'
import { CalendarDays, Check, Plus, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useTypeMutations } from '@/lib/data'
import { addDaysISO, formatDate, relativeDay, splitISO, todayISO, WEEKDAYS, weekdayOf } from '@/lib/dates'
import { moneyShort } from '@/lib/money'
import { MAX_AMOUNT } from '@/lib/config'
import { CategoryGlyph } from '@/components/ui'
import { appendOperator, evalArithmetic } from './parser'

/* ------------------------------- amount ---------------------------------- */

/**
 * The big amount field. Accepts "120+80+45" (resolved on blur or Enter), and
 * carries its own + and − keys because a phone's decimal keypad has neither.
 */
export function AmountInput({
  value,
  onChange,
  inputRef,
  autoFocus,
  onEnter,
}: {
  value: string
  onChange: (v: string) => void
  inputRef?: RefObject<HTMLInputElement | null>
  autoFocus?: boolean
  onEnter?: () => void
}) {
  const own = useRef<HTMLInputElement>(null)
  const ref = inputRef ?? own
  const resolve = () => {
    const r = evalArithmetic(value)
    if (r !== null) onChange(String(r))
  }
  const preview = evalArithmetic(value)
  const op = (o: '+' | '-') => {
    onChange(appendOperator(value, o))
    ref.current?.focus()
  }
  return (
    <div>
      <div className="flex items-center gap-2 rounded-3xl border border-line bg-surface-2 px-4 py-2 transition focus-within:border-brand/60 focus-within:ring-4 focus-within:ring-brand/15">
        <span className="font-display text-3xl font-medium text-ink-3">₹</span>
        <input
          ref={ref}
          aria-label="Amount"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="next"
          placeholder="0"
          autoFocus={autoFocus}
          data-autofocus={autoFocus ? '' : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9.+\-*/()₹, ]/g, ''))}
          onBlur={resolve}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              resolve()
              onEnter?.()
            }
          }}
          className="num min-w-0 flex-1 bg-transparent font-display text-4xl font-medium outline-none placeholder:text-ink-3/50"
        />
        <div className="flex shrink-0 gap-1">
          <KeyButton label="Plus" onClick={() => op('+')}>
            +
          </KeyButton>
          <KeyButton label="Minus" onClick={() => op('-')}>
            −
          </KeyButton>
        </div>
      </div>
      {preview !== null && (
        <p className="mt-2 pl-4 text-sm text-ink-3">
          = <span className="money num font-medium text-ink-2">{moneyShort(preview)}</span>
        </p>
      )}
    </div>
  )
}

function KeyButton({ label, onClick, children }: { label: string; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="grid size-11 place-items-center rounded-2xl bg-surface-3 text-xl font-medium text-ink-2 transition hover:text-ink active:scale-[0.98]"
    >
      {children}
    </button>
  )
}

/** Chips under the amount: what you have actually spent here, or +50/+100… */
export function AmountChips({ suggestions, value, onChange }: { suggestions: number[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="rail -mx-5 mt-3 px-5">
      {suggestions.length
        ? suggestions.map((a) => (
            <button key={a} type="button" className={cn('chip', Number(value) === a && 'chip-on')} title="You have spent this before" onClick={() => onChange(String(a))}>
              <span className="money num">{moneyShort(a)}</span>
            </button>
          ))
        : [50, 100, 200, 500].map((step) => (
            <button
              key={step}
              type="button"
              className="chip"
              onClick={() => {
                const current = evalArithmetic(value) ?? (parseFloat(value) || 0)
                onChange(String(Math.min(current + step, MAX_AMOUNT)))
              }}
            >
              +{step}
            </button>
          ))}
      {value && (
        <button type="button" className="chip" onClick={() => onChange('')}>
          Clear
        </button>
      )}
    </div>
  )
}

/* -------------------------------- type ----------------------------------- */

/** Every type as a chip with its icon; the most used first; a new one inline. */
export function TypePicker({ value, onChange, names, order }: { value: string; onChange: (v: string) => void; names: string[]; order?: Record<string, number> }) {
  const mutate = useTypeMutations()
  const [adding, setAdding] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const sorted = [...names].sort((a, b) => (order?.[b] ?? 0) - (order?.[a] ?? 0) || a.localeCompare(b))
  const LIMIT = 9
  let shown = expanded ? sorted : sorted.slice(0, LIMIT)
  if (value && !shown.includes(value) && sorted.includes(value)) shown = [...shown.slice(0, LIMIT - 1), value]

  const submitNew = async () => {
    if (adding === null) return
    const made = await mutate.add(adding)
    if (made) {
      onChange(made)
      setAdding(null)
    }
  }

  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Type">
      {shown.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          onClick={() => onChange(n)}
          className={cn('chip min-h-11 max-w-full px-3 py-1', value === n && 'chip-on')}
        >
          <CategoryGlyph name={n} />
          <span className="min-w-0 truncate">{n}</span>
          {value === n && <Check className="size-3.5 shrink-0" />}
        </button>
      ))}
      {!expanded && sorted.length > LIMIT && (
        <button type="button" className="chip min-h-11" onClick={() => setExpanded(true)}>
          +{sorted.length - LIMIT} more
        </button>
      )}
      {adding === null ? (
        <button type="button" className="chip min-h-11 border-dashed" onClick={() => setAdding('')}>
          <Plus className="size-4" /> New type
        </button>
      ) : (
        <span className="inline-flex min-h-11 items-center gap-1 rounded-full border border-brand/50 bg-surface-2 py-1 pr-1 pl-3">
          <input
            autoFocus
            aria-label="New type name"
            placeholder="e.g. Groceries"
            maxLength={40}
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void submitNew()
              } else if (e.key === 'Escape') {
                e.stopPropagation()
                setAdding(null)
              }
            }}
            className="w-32 bg-transparent text-base outline-none md:text-sm"
          />
          <button type="button" aria-label="Add type" onClick={submitNew} className="grid size-8 place-items-center rounded-full bg-brand text-on-brand">
            <Check className="size-4" />
          </button>
          <button type="button" aria-label="Cancel" onClick={() => setAdding(null)} className="grid size-8 place-items-center rounded-full text-ink-3 hover:text-ink">
            <X className="size-4" />
          </button>
        </span>
      )}
    </div>
  )
}

/* -------------------------------- date ----------------------------------- */

export function DatePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const today = todayISO()
  const yesterday = addDaysISO(today, -1)
  const picker = useRef<HTMLInputElement>(null)
  const other = value !== today && value !== yesterday
  const p = splitISO(value)
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={cn('chip min-h-11', value === today && 'chip-on')} onClick={() => onChange(today)}>
          Today
        </button>
        <button type="button" className={cn('chip min-h-11', value === yesterday && 'chip-on')} onClick={() => onChange(yesterday)}>
          Yesterday
        </button>
        <label className={cn('chip relative min-h-11 cursor-pointer', other && 'chip-on')}>
          <CalendarDays className="size-4" />
          {other ? formatDate(value) : 'Pick a date'}
          <input
            ref={picker}
            type="date"
            aria-label="Date"
            max={addDaysISO(today, 366)}
            value={value}
            onChange={(e) => e.target.value && onChange(e.target.value)}
            onClick={() => picker.current?.showPicker?.()}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
      </div>
      <p className={cn('mt-2 text-xs', value !== today ? 'font-medium text-warn' : 'text-ink-3')}>
        {p ? `${WEEKDAYS[weekdayOf(value)]}, ${formatDate(value)}` : ''}
        {value === today ? ' · Today' : value === yesterday ? ' · Yesterday' : value > today ? ' · Future date' : ` · ${relativeDay(value)}`}
      </p>
    </div>
  )
}

/* ------------------------------- billed ---------------------------------- */

export function BilledToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="inline-flex rounded-2xl border border-line bg-surface-2 p-1" role="radiogroup" aria-label="Billing">
      {[
        { v: false, label: 'Unbilled' },
        { v: true, label: 'Billed' },
      ].map((o) => (
        <button
          key={o.label}
          type="button"
          role="radio"
          aria-checked={value === o.v}
          onClick={() => onChange(o.v)}
          className={cn('min-h-9 rounded-xl px-3 text-sm font-medium transition', value === o.v ? (o.v ? 'bg-info/20 text-info' : 'bg-surface text-ink shadow-sm') : 'text-ink-3 hover:text-ink-2')}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
