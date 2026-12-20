import { useMemo, useState, type FormEvent } from 'react'
import { Copy, Trash2 } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useDeleteExpense, useUpdateExpenses, validateExpense } from '@/lib/data'
import { closeEdit, openAdd, useUi } from '@/lib/ui-store'
import { confirmDialog } from '@/lib/confirm'
import { toast, haptic } from '@/lib/toast'
import { money } from '@/lib/money'
import { formatDate } from '@/lib/dates'
import { MAX_NOTE_LENGTH } from '@/lib/config'
import type { Expense, NewExpense } from '@/lib/types'
import { Button, Field, Sheet } from '@/components/ui'
import { readAmount } from './parser'
import { useQuickModel } from './model'
import { AmountInput, BilledToggle, DatePicker, TypePicker } from './fields'

/** The global Edit sheet, opened from any row with openEdit(expense). */
export function EditExpenseHost() {
  const { edit } = useUi()
  return (
    <Sheet open={!!edit} onClose={closeEdit} title="Edit expense" subtitle={edit ? `Logged for ${formatDate(edit.date)}` : undefined}>
      {edit && <EditForm key={String(edit.id)} expense={edit} />}
    </Sheet>
  )
}

function EditForm({ expense }: { expense: Expense }) {
  const { settings } = useAuth()
  const { model, typeNames } = useQuickModel()
  const update = useUpdateExpenses()
  const remove = useDeleteExpense()
  const [amount, setAmount] = useState(String(expense.amount))
  const [type, setType] = useState(expense.type)
  const [note, setNote] = useState(expense.note ?? '')
  const [date, setDate] = useState(expense.date)
  const [billed, setBilled] = useState(expense.billed)
  // A type that has since been renamed away still shows, so it is not silently lost.
  const names = useMemo(() => (typeNames.includes(expense.type) ? typeNames : [...typeNames, expense.type]), [typeNames, expense.type])

  const patch: Partial<NewExpense> = {}
  const value = readAmount(amount)
  if (Math.round(value * 100) !== Math.round(expense.amount * 100)) patch.amount = Math.round(value * 100) / 100
  if (type !== expense.type) patch.type = type
  if (note.trim() !== (expense.note ?? '')) patch.note = note.trim()
  if (date !== expense.date) patch.date = date
  if (settings.trackBilling && billed !== expense.billed) patch.billed = billed
  const dirty = Object.keys(patch).length > 0

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!dirty) return closeEdit()
    const problem = validateExpense({ amount: value, type, note: note.trim(), date, billed })
    if (problem) return toast(problem, 'error')
    if (await update.mutateAsync([{ id: expense.id, patch }])) {
      haptic(12)
      closeEdit()
    }
  }

  const del = async () => {
    const ok = await confirmDialog({ title: 'Delete this expense?', message: `${money(expense.amount)} · ${expense.note || expense.type} on ${formatDate(expense.date)}. You can undo straight after.`, confirmLabel: 'Delete', danger: true })
    if (!ok) return
    closeEdit()
    remove.mutate({ expense })
  }

  return (
    <form onSubmit={save} className="space-y-5 pt-1">
      <AmountInput value={amount} onChange={setAmount} />
      <Field label="What was it for?">
        <input className="field" maxLength={MAX_NOTE_LENGTH} list="et-edit-note-suggestions" value={note} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
        <datalist id="et-edit-note-suggestions">
          {[...model.noteIndex.values()].slice(0, 150).map((n) => (
            <option key={n.note} value={n.note} />
          ))}
        </datalist>
      </Field>
      <div>
        <span className="label">Type</span>
        <TypePicker value={type} onChange={setType} names={names} order={model.typeCounts} />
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
      <div className="pb-safe sticky bottom-0 z-10 -mx-5 -mb-5 flex flex-wrap gap-2 border-t border-line bg-surface/95 px-5 py-3 backdrop-blur">
        <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={del} aria-label="Delete">
          Delete
        </Button>
        <Button
          variant="secondary"
          icon={<Copy className="size-4" />}
          onClick={() => {
            closeEdit()
            openAdd({ amount: expense.amount, type: expense.type, note: expense.note ?? '', billed: expense.billed, source: 'Copied from an earlier expense' })
          }}
        >
          Log again
        </Button>
        <Button type="submit" className="ml-auto min-w-28" loading={update.isPending} disabled={!dirty}>
          Save
        </Button>
      </div>
    </form>
  )
}
