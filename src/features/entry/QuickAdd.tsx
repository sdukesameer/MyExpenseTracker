import { useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, Maximize2, Sparkles, Zap } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useAddExpense } from '@/lib/data'
import { openAdd } from '@/lib/ui-store'
import { toast, haptic } from '@/lib/toast'
import { money, moneyShort } from '@/lib/money'
import { formatDate, todayISO } from '@/lib/dates'
import { cn } from '@/lib/cn'
import { TypeBadge } from '@/components/ui'
import { parseQuickAdd, type Preset } from './parser'
import { dateSuffix, useQuickModel, useWorkingDate } from './model'
import { VoiceButton } from './VoiceButton'
import { spokenToQuickText } from './voice'
import { confirmDuplicate } from './AddExpenseSheet'

/**
 * "450 lunch swiggy" → an expense. Files on the working date when the parse is
 * complete; otherwise opens the full sheet prefilled with what was understood.
 */
export function QuickAddBar() {
  const { settings } = useAuth()
  const { model, typeNames } = useQuickModel()
  const add = useAddExpense()
  const date = useWorkingDate()
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const parsed = useMemo(() => parseQuickAdd(text, model, typeNames), [text, model, typeNames])
  const complete = !!parsed && parsed.amount !== null && !!parsed.type && !!parsed.note
  const billedDefault = settings.trackBilling && settings.defaultBilled

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!parsed) return input.current?.focus()
    if (!complete) {
      openAdd({ amount: parsed.amount ?? undefined, note: parsed.note || undefined, type: parsed.type || undefined, date, source: 'Finish what quick add understood' })
      setText('')
      return
    }
    const saved = await add.mutateAsync({
      fields: { amount: parsed.amount!, note: parsed.note, type: parsed.type, date, billed: billedDefault },
      opts: { warnDuplicate: true, confirmDuplicate, message: `Added ${money(parsed.amount!)} · ${parsed.type}${dateSuffix(date)}` },
    })
    if (saved) {
      haptic(12)
      setText('')
      input.current?.focus()
    }
  }

  const preset = async (p: Preset) => {
    const saved = await add.mutateAsync({
      fields: { amount: p.amount, note: p.note, type: p.type, date, billed: settings.trackBilling ? p.billed : false },
      opts: { warnDuplicate: true, confirmDuplicate, message: `Added ${money(p.amount)} · ${p.note}${dateSuffix(date)}` },
    })
    if (saved) haptic(12)
  }

  const heard = (said: string) => {
    const { text: t, amount } = spokenToQuickText(said)
    setText(t)
    if (amount === null) toast(`Heard “${said}” — no amount in that, add one`, 'warning')
    input.current?.focus()
  }

  return (
    <section className="card card-pad animate-rise" style={{ animationDelay: '90ms' }} aria-label="Quick add">
      <form onSubmit={submit} className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-line bg-surface-2 pl-3.5 transition focus-within:border-brand/60 focus-within:ring-4 focus-within:ring-brand/15">
          <Sparkles className="size-4 shrink-0 text-brand-ink" />
          <input
            ref={input}
            aria-label="Quick add"
            placeholder="450 lunch swiggy"
            autoComplete="off"
            enterKeyHint="send"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="h-12 min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-3"
          />
          {text && (
            <button
              type="button"
              aria-label="Open in the full form"
              title="Open in the full form"
              onClick={() => {
                openAdd({ amount: parsed?.amount ?? undefined, note: parsed?.note || undefined, type: parsed?.type || undefined, date })
                setText('')
              }}
              className="mr-1 grid size-9 place-items-center rounded-xl text-ink-3 hover:bg-surface-3 hover:text-ink"
            >
              <Maximize2 className="size-4" />
            </button>
          )}
        </div>
        <VoiceButton onHeard={heard} className="size-12" />
        <button
          type="submit"
          aria-label={complete ? 'Add' : 'Continue'}
          disabled={!text.trim() || add.isPending}
          className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand to-brand-2 text-white shadow-lg shadow-brand/30 transition active:scale-90 disabled:opacity-40"
        >
          <ArrowUp className="size-5" strokeWidth={2.5} />
        </button>
      </form>

      <div className="mt-2 min-h-6 px-1 text-sm" aria-live="polite">
        {parsed ? (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-2">
            {parsed.amount !== null ? <span className="money num font-semibold text-ink">{money(parsed.amount)}</span> : <span className="text-warn">add an amount</span>}
            <span className="text-ink-3">·</span>
            {parsed.type ? <TypeBadge name={parsed.type} /> : <span className="text-warn">pick a type</span>}
            {parsed.note && (
              <>
                <span className="text-ink-3">·</span>
                <span className="truncate">{parsed.note}</span>
              </>
            )}
            {date !== todayISO() && <span className="rounded-md bg-warn/15 px-1.5 text-xs font-semibold text-warn">{formatDate(date)}</span>}
            <span className="ml-auto text-xs text-ink-3">{complete ? 'Enter to add' : 'Enter to finish in the form'}</span>
          </p>
        ) : (
          <p className="text-xs text-ink-3">
            Type or say it in any order — the amount, a type, and what it was for.
            {date !== todayISO() && <span className="ml-1 font-semibold text-warn">Filing on {formatDate(date)}.</span>}
          </p>
        )}
      </div>

      {model.presets.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-ink-3 uppercase">
            <Zap className="size-3.5" /> One tap
          </p>
          <div className="rail -mx-4 px-4 sm:-mx-5 sm:px-5">
            {model.presets.map((p) => (
              <button
                key={`${p.note}|${p.amount}|${p.type}`}
                type="button"
                title={`${p.note} · ${p.type}`}
                disabled={add.isPending}
                onClick={() => preset(p)}
                className={cn('chip min-h-11 max-w-56')}
              >
                <span className="truncate">{p.note}</span>
                <span className="money num font-semibold text-ink">{moneyShort(p.amount)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
