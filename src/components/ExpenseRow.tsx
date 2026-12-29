import { useRef, useState, type ReactNode } from 'react'
import { Check, Clock, Copy, Trash2 } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useAuth } from '@/lib/auth'
import { useDeleteExpense } from '@/lib/data'
import { openAdd, openEdit } from '@/lib/ui-store'
import { relativeDay } from '@/lib/dates'
import { shiftOf, speedometer, staysOpen } from '@/lib/drag'
import type { Expense } from '@/lib/types'
import { CategoryIcon, Money } from './ui'

/** How far a row slides to show its two buttons. */
const REVEAL = -132

/**
 * One expense. Tap to edit. On touch screens, swipe left to reveal delete and
 * "log again"; on a mouse, the same two appear on hover.
 */
export function ExpenseRow({
  expense,
  showDate = false,
  highlight,
  selectable,
  selected,
  onSelect,
}: {
  expense: Expense
  showDate?: boolean
  highlight?: (text: string) => ReactNode
  selectable?: boolean
  selected?: boolean
  onSelect?: () => void
}) {
  const { settings } = useAuth()
  const remove = useDeleteExpense()
  const [revealed, setRevealed] = useState(false)
  const front = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; from: number; at: number; meter: ReturnType<typeof speedometer> } | null>(null)
  const swiping = useRef(false)

  const hl = (t: string) => (highlight ? highlight(t) : t)
  const note = expense.note || expense.type

  // The row follows the finger directly, without a render for every move; the
  // transition is only for letting go.
  const place = (x: number, moving: boolean) => {
    if (!front.current) return
    front.current.style.transition = moving ? 'none' : ''
    front.current.style.transform = x ? `translateX(${x}px)` : ''
  }
  const settle = (open: boolean) => {
    place(open ? REVEAL : 0, false)
    setRevealed(open)
  }
  const onTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (selectable) return
    const { clientX: x, clientY: y } = e.touches[0]
    const from = shiftOf(e.currentTarget, 'x')
    drag.current = { x, y, from, at: from, meter: speedometer(x, e.timeStamp) }
    swiping.current = false
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const d = drag.current
    if (!d) return
    const { clientX: x, clientY: y } = e.touches[0]
    const [mx, my] = [Math.abs(x - d.x), Math.abs(y - d.y)]
    if (!swiping.current && mx > 8 && mx > my) swiping.current = true
    if (!swiping.current) return
    d.meter.move(x, e.timeStamp)
    const at = Math.min(0, d.from + x - d.x)
    // Past the buttons it resists: there is nothing more to show.
    d.at = at < REVEAL ? REVEAL + (at - REVEAL) / 5 : at
    place(d.at, true)
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const d = drag.current
    drag.current = null
    if (d && swiping.current) settle(staysOpen(d.at, REVEAL, d.meter.speed(e.timeStamp)))
  }
  // The browser took the touch over, usually to scroll: back to how it was.
  const onTouchCancel = () => {
    drag.current = null
    settle(revealed)
  }
  const activate = () => {
    if (swiping.current) {
      swiping.current = false
      return
    }
    if (revealed) return settle(false)
    if (selectable) return onSelect?.()
    if (!expense.pending) openEdit(expense)
  }
  const again = () => {
    settle(false)
    openAdd({ amount: expense.amount, type: expense.type, note: expense.note ?? '', billed: expense.billed, source: 'Copied from an earlier expense' })
  }

  return (
    <div className="group relative overflow-hidden rounded-2xl">
      <div className="absolute inset-y-0 right-0 flex items-stretch md:hidden" inert={!revealed}>
        <button type="button" onClick={again} className="flex w-16 flex-col items-center justify-center gap-0.5 bg-info/20 text-[11px] font-medium text-info">
          <Copy className="size-4" /> Again
        </button>
        <button type="button" onClick={() => remove.mutate({ expense })} className="flex w-16 flex-col items-center justify-center gap-0.5 bg-bad/20 text-[11px] font-medium text-bad">
          <Trash2 className="size-4" /> Delete
        </button>
      </div>
      <div
        ref={front}
        role="button"
        tabIndex={0}
        onClick={activate}
        onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), activate())}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchCancel}
        className={cn(
          'relative flex touch-pan-y touch-pinch-zoom items-center gap-3 bg-surface px-3 py-2 transition-[transform,background-color] duration-250 hover:bg-surface-2 active:bg-surface-2',
          selected && 'bg-brand/10 hover:bg-brand/15',
          expense.pending && 'opacity-80',
        )}
      >
        {selectable ? (
          <span className={cn('grid size-10 shrink-0 place-items-center rounded-2xl border-2 transition', selected ? 'border-brand bg-brand text-on-brand' : 'border-line-strong')}>
            {selected && <Check className="size-4.5" />}
          </span>
        ) : (
          <CategoryIcon name={expense.type} />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">{hl(note)}</p>
          <p className="mt-0.5 flex items-center gap-2 truncate text-xs text-ink-3">
            <span className="min-w-0 truncate">{hl(expense.type)}</span>
            {showDate && <span className="shrink-0">· {relativeDay(expense.date)}</span>}
            {settings.trackBilling && expense.billed && <span className="shrink-0 rounded-md bg-info/15 px-2 py-px text-[11px] font-medium text-info">Billed</span>}
            {expense.pending && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-warn/15 px-2 py-px text-[11px] font-medium text-warn">
                <Clock className="size-3" /> Pending
              </span>
            )}
          </p>
        </div>
        <Money value={expense.amount} className="text-[15px] font-medium" />
        {!selectable && (
          <div className="hidden gap-0.5 md:group-focus-within:flex md:group-hover:flex">
            <button type="button" aria-label="Log again" title="Log again" onClick={(e) => (e.stopPropagation(), again())} className="grid size-8 place-items-center rounded-xl text-ink-3 hover:bg-surface-3 hover:text-ink">
              <Copy className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Delete"
              title="Delete"
              onClick={(e) => (e.stopPropagation(), remove.mutate({ expense }))}
              className="grid size-8 place-items-center rounded-xl text-ink-3 hover:bg-bad/15 hover:text-bad"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
