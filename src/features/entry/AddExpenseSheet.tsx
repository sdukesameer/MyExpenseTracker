import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Landmark, ScanLine } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { duplicateMessage, useAddExpense } from '@/lib/data'
import { closeAdd, useUi, type AddPrefill } from '@/lib/ui-store'
import { confirmDialog } from '@/lib/confirm'
import { toast, haptic } from '@/lib/toast'
import { money } from '@/lib/money'
import { MAX_NOTE_LENGTH } from '@/lib/config'
import type { Expense } from '@/lib/types'
import { Button, Field, Notice, Sheet } from '@/components/ui'
import { settleCapture } from '@/features/capture/api'
import { guessTypeForNote, parseQuickAdd, readAmount, suggestedAmounts } from './parser'
import { getWorkingDate, setWorkingDate, useQuickModel } from './model'
import { AmountChips, AmountInput, BilledToggle, DatePicker, TypePicker } from './fields'
import { ScanSheet, type ScanResult } from './ScanSheet'
import { VoiceButton } from './VoiceButton'
import { spokenToQuickText } from './voice'

/** Ask before logging the same amount, type and date twice. */
export const confirmDuplicate = (clash: Expense) =>
  confirmDialog({ title: 'Already logged?', message: duplicateMessage(clash), confirmLabel: 'Add anyway', cancelLabel: 'Don’t add' })

/** The global Add sheet, opened from anywhere with openAdd(prefill). */
export function AddExpenseHost() {
  const { add } = useUi()
  // A fresh form for every opening, even with the same prefill.
  const seq = useRef(0)
  const key = useMemo(() => (add ? ++seq.current : seq.current), [add])
  const [scanOpen, setScanOpen] = useState(false)
  const [scanned, setScanned] = useState<ScanResult | null>(null)

  useEffect(() => {
    if (add?.scan) setScanOpen(true)
    if (!add) {
      setScanOpen(false)
      setScanned(null)
    }
  }, [add])

  return (
    <>
      <Sheet open={!!add} onClose={closeAdd} title="Add expense" subtitle={add?.source} size="md">
        {add && <AddForm key={key} prefill={add} onScan={() => setScanOpen(true)} scanned={scanned} onScannedUsed={() => setScanned(null)} />}
      </Sheet>
      <ScanSheet
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onApply={(r) => {
          setScanned(r)
          setScanOpen(false)
        }}
      />
    </>
  )
}

function AddForm({ prefill, onScan, scanned, onScannedUsed }: { prefill: AddPrefill; onScan: () => void; scanned: ScanResult | null; onScannedUsed: () => void }) {
  const { settings } = useAuth()
  const { model, typeNames } = useQuickModel()
  const add = useAddExpense()
  const amountRef = useRef<HTMLInputElement>(null)
  const noteRef = useRef<HTMLInputElement>(null)

  const [amount, setAmount] = useState(prefill.amount ? String(prefill.amount) : '')
  const [type, setType] = useState(prefill.type ?? '')
  // A type chosen by hand (or handed in) is never overwritten by a guess.
  const [typeChosen, setTypeChosen] = useState(!!prefill.type)
  const [note, setNote] = useState(prefill.note ?? '')
  const [date, setDate] = useState(prefill.date ?? getWorkingDate())
  const [billed, setBilled] = useState(prefill.billed ?? (settings.trackBilling && settings.defaultBilled))
  const [mismatch, setMismatch] = useState<string | null>(null)
  const [justAdded, setJustAdded] = useState(0)
  const fromBank = !!prefill.captureId

  // Bring in the scanner's items.
  useEffect(() => {
    if (!scanned) return
    setNote(scanned.note)
    const bank = fromBank ? readAmount(amount) : NaN
    if (bank > 0) {
      // The bank is right about the amount; the receipt only supplies the items.
      setMismatch(Math.round(bank * 100) !== Math.round(scanned.amount * 100) ? `The receipt adds up to ${money(scanned.amount)}; kept the bank’s ${money(bank)}.` : null)
    } else setAmount(String(scanned.amount))
    if (!typeChosen) {
      const g = guessTypeForNote(model, scanned.note, typeNames)
      if (g.type) {
        setType(g.type)
        setTypeChosen(true)
      }
    }
    toast(`${scanned.lines} line${scanned.lines === 1 ? '' : 's'} brought in — check it over, then add.`, 'success')
    onScannedUsed()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanned])

  // Keep Type (and an empty Amount) in step with what is typed in Note.
  useEffect(() => {
    const t = setTimeout(() => {
      const g = guessTypeForNote(model, note, typeNames)
      if (g.amount !== null) setAmount((a) => (a.trim() ? a : String(g.amount)))
      if (!typeChosen && g.type) setType(g.type)
    }, 200)
    return () => clearTimeout(t)
  }, [note, typeChosen, model, typeNames])

  const chips = useMemo(() => suggestedAmounts(model, note, type, 4), [model, note, type])
  const noteOptions = useMemo(() => [...model.noteIndex.values()].sort((a, b) => b.count - a.count).slice(0, 200), [model])

  const save = async (another: boolean) => {
    const value = readAmount(amount)
    const saved = await add.mutateAsync({
      fields: { amount: value, type, note: note.trim(), date, billed: settings.trackBilling ? billed : false },
      opts: { warnDuplicate: true, confirmDuplicate },
    })
    if (!saved) return
    haptic(12)
    setWorkingDate(date)
    if (prefill.captureId) await settleCapture(prefill.captureId, saved)
    if (another && !prefill.captureId) {
      setAmount('')
      setNote('')
      setTypeChosen(false)
      setMismatch(null)
      setBilled(settings.trackBilling && settings.defaultBilled)
      setJustAdded((n) => n + 1)
      amountRef.current?.focus()
    } else closeAdd()
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void save(false)
  }

  const heard = (said: string) => {
    const { text, amount: spoken } = spokenToQuickText(said)
    const parsed = parseQuickAdd(text, model, typeNames)
    if (spoken === null) toast(`Heard “${said}” — no amount in that, add one`, 'warning')
    if (parsed?.amount != null) setAmount(String(parsed.amount))
    if (parsed?.note) setNote(parsed.note)
    if (parsed?.type) {
      setType(parsed.type)
      setTypeChosen(true)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5 pt-1" id="add-expense-form">
      {fromBank && (
        <Notice tone="info">
          <span className="inline-flex items-center gap-1.5">
            <Landmark className="size-4" /> From your bank — the amount and date are the bank’s. Add what it was for.
          </span>
        </Notice>
      )}
      {justAdded > 0 && <p className="text-center text-xs font-medium text-good">Added {justAdded} — next one</p>}

      <div>
        <AmountInput value={amount} onChange={setAmount} inputRef={amountRef} autoFocus={!prefill.amount} onEnter={() => noteRef.current?.focus()} />
        <AmountChips suggestions={chips} value={amount} onChange={setAmount} />
        {mismatch && <Notice tone="warn" className="mt-2">{mismatch}</Notice>}
      </div>

      <Field label="What was it for?">
        <div className="flex gap-2">
          <input
            ref={noteRef}
            className="field"
            list="et-note-suggestions"
            placeholder="Lunch at office"
            maxLength={MAX_NOTE_LENGTH}
            enterKeyHint="done"
            autoComplete="off"
            autoFocus={!!prefill.amount && !prefill.note}
            data-autofocus={prefill.amount && !prefill.note ? '' : undefined}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <VoiceButton onHeard={heard} />
          <button
            type="button"
            onClick={onScan}
            aria-label="Scan a receipt"
            title="Scan a receipt"
            className="grid size-11 shrink-0 place-items-center rounded-2xl bg-surface-2 text-ink-2 transition hover:bg-surface-3 hover:text-ink active:scale-[0.98]"
          >
            <ScanLine className="size-4.5" />
          </button>
        </div>
        <datalist id="et-note-suggestions">
          {noteOptions.map((n) => (
            <option key={n.note} value={n.note}>
              {n.type} · {money(n.amount)}
            </option>
          ))}
        </datalist>
      </Field>

      <div>
        <span className="label">Type</span>
        <TypePicker
          value={type}
          names={typeNames}
          order={model.typeCounts}
          onChange={(t) => {
            setType(t)
            setTypeChosen(true)
          }}
        />
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="label">Date</span>
          <DatePicker value={date} onChange={setDate} />
        </div>
        {settings.trackBilling && (
          <div>
            <span className="label">Billing</span>
            <BilledToggle value={billed} onChange={setBilled} />
          </div>
        )}
      </div>

      <div className="pb-safe sticky bottom-0 z-10 -mx-5 -mb-5 flex gap-2 border-t border-line bg-surface/95 px-5 py-3 backdrop-blur">
        {!fromBank && (
          <Button variant="secondary" size="lg" className="flex-1 px-3 whitespace-nowrap" disabled={add.isPending} onClick={() => save(true)}>
            Add another
          </Button>
        )}
        <Button type="submit" size="lg" className="flex-[2]" loading={add.isPending}>
          Add {readAmount(amount) > 0 ? money(readAmount(amount)) : 'expense'}
        </Button>
      </div>
    </form>
  )
}
