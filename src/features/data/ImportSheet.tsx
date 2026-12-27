import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, CheckCircle2, ClipboardPaste, Copy, FileUp, Plus, Table2, Trash2, Upload, X } from 'lucide-react'
import { useAuth, useUser } from '@/lib/auth'
import { invalidateLedger, keys, useExpenses, useTypes } from '@/lib/data'
import { supabase, errorMessage } from '@/lib/supabase'
import { toast } from '@/lib/toast'
import { confirmDialog } from '@/lib/confirm'
import { readDevicePref, writeDevicePref } from '@/lib/settings'
import { todayISO } from '@/lib/dates'
import { money } from '@/lib/money'
import { MAX_NOTE_LENGTH } from '@/lib/config'
import { cn } from '@/lib/cn'
import { Button, IconButton, Notice, Segmented, Sheet } from '@/components/ui'
import { cleanKeys, gridAmount, gridRowBlank, gridToRaw, missingHeaders, unknownTypes, validateImportRow, type GridRow, type ImportRow, type RawRow } from './importer'

type Tab = 'file' | 'grid'
type Step = 'source' | 'review' | 'done'

const blankRow = (after?: GridRow, billed = false): GridRow => ({ date: after?.date || todayISO(), type: '', note: '', amount: '', billed: after ? after.billed : billed, issues: [] })

/** Rows of the first sheet of a workbook, read by SheetJS (loaded on demand). */
async function readRows(input: { bytes: Uint8Array; text?: false } | { text: string }): Promise<RawRow[]> {
  const XLSX = await import('xlsx')
  // Plain text (a paste, a .csv) is read with value parsing OFF: SheetJS would
  // otherwise read 05/08/2026 month-first, as 8 May. Every cell stays the
  // string that was written and the validator reads it day-first. Real date
  // cells in .xlsx/.xls still arrive as dates (cellDates).
  const book =
    'bytes' in input
      ? XLSX.read(input.bytes, { type: 'array', cellDates: true, dateNF: 'yyyy-mm-dd' })
      : XLSX.read(input.text, { type: 'string', raw: true })
  const sheet = book.Sheets[book.SheetNames[0]]
  if (!sheet) return []
  // dateNF is load-bearing: without it a date cell renders as "8/5/26", ambiguous and unparseable.
  return (XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false, dateNF: 'yyyy-mm-dd' }) as RawRow[]).map(cleanKeys)
}

export function ImportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const user = useUser()
  const qc = useQueryClient()
  const { settings } = useAuth()
  const { names } = useTypes()
  const track = settings.trackBilling
  const [tab, setTab] = useState<Tab>(() => readDevicePref<Tab>('importTab', 'file'))
  const [step, setStep] = useState<Step>('source')
  const [source, setSource] = useState<Tab>('file')
  const [raw, setRaw] = useState<RawRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ added: number; skipped: number } | null>(null)

  const draftKey = `importGridDraft:${user.id}`
  const [grid, setGrid] = useState<GridRow[]>(() => loadDraft(draftKey))
  // Never an empty grid: no draft, or every row cleared, leaves one blank row.
  if (!grid.length) setGrid([blankRow(undefined, track && settings.defaultBilled)])
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        if (grid.some((r) => !gridRowBlank(r))) localStorage.setItem(draftKey, JSON.stringify(grid))
        else localStorage.removeItem(draftKey)
      } catch {
        /* storage blocked: the grid still works */
      }
    }, 300)
    return () => clearTimeout(t)
  }, [grid, draftKey])

  const validated = useMemo(() => raw.map((r) => validateImportRow(r, names, track)), [raw, names, track])
  const valid = validated.filter((r) => r.valid)
  const missingTypes = unknownTypes(validated)

  const reset = () => {
    setStep('source')
    setRaw([])
    setError(null)
    setDone(null)
  }
  const close = () => {
    reset()
    onClose()
  }
  const switchTab = (t: Tab) => {
    setTab(t)
    writeDevicePref('importTab', t)
    setError(null)
  }

  const accept = useCallback(
    (rows: RawRow[], from: Tab, empty: string) => {
      if (!rows.length) return setError(empty)
      if (from !== 'grid') {
        const missing = missingHeaders(Object.keys(rows[0]), track)
        if (missing.length) return setError(`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}. Found: ${Object.keys(rows[0]).join(', ') || 'nothing'}.`)
      }
      setError(null)
      setSource(from)
      setRaw(rows)
      setStep('review')
    },
    [track],
  )

  const onFile = async (file: File) => {
    setError(null)
    try {
      const csv = /\.(csv|tsv|txt)$/i.test(file.name) || /^text\//.test(file.type)
      const rows = csv ? await readRows({ text: await file.text() }) : await readRows({ bytes: new Uint8Array(await file.arrayBuffer()) })
      accept(rows, 'file', 'The file appears to be empty')
    } catch {
      setError('Could not read that file. Use .xlsx, .xls or .csv.')
    }
  }
  const onPaste = useCallback(
    async (text: string) => {
      const t = text.replace(/\r\n/g, '\n').trim()
      if (!t) return
      if (!t.includes('\n')) return setError('That is a single line. Copy the header row and the rows beneath it together.')
      try {
        accept(await readRows({ text: t }), 'file', 'Nothing usable in what was pasted')
      } catch {
        setError('Could not read what was pasted')
      }
    },
    [accept],
  )

  // Ctrl/Cmd+V anywhere on the File tab: Excel, Sheets and Numbers copy cells as TSV with the header on top.
  useEffect(() => {
    if (!open || step !== 'source' || tab !== 'file') return
    const handler = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea')) return
      const text = e.clipboardData?.getData('text/plain')
      if (!text?.trim()) return
      e.preventDefault()
      void onPaste(text)
    }
    document.addEventListener('paste', handler)
    return () => document.removeEventListener('paste', handler)
  }, [open, step, tab, onPaste])

  const createMissing = async () => {
    setBusy(true)
    const { error: e } = await supabase.from('expense_types').insert(missingTypes.map((name) => ({ user_id: user.id, name: name.trim().replace(/\s+/g, ' ').slice(0, 40) })))
    await qc.invalidateQueries({ queryKey: keys.types(user.id) })
    setBusy(false)
    if (e) toast(`Could not create: ${errorMessage(e)}`, 'error')
    else toast(`Added ${missingTypes.length} categor${missingTypes.length === 1 ? 'y' : 'ies'}`, 'success')
  }

  const upload = async () => {
    if (!valid.length) return
    setBusy(true)
    const rows = valid.map((r) => ({ user_id: user.id, amount: r.amount, date: r.date, type: r.type, note: r.note, billed: track ? r.billed : false }))
    let added = 0
    try {
      // Chunked, so a large import stays under request-size limits.
      for (let i = 0; i < rows.length; i += 200) {
        const { error: e } = await supabase.from('expenses').insert(rows.slice(i, i + 200))
        if (e) throw e
        added += Math.min(200, rows.length - i)
      }
    } catch (e) {
      setBusy(false)
      await invalidateLedger(qc, user.id)
      return setError(`Upload stopped after ${added} rows: ${errorMessage(e)}`)
    }
    await invalidateLedger(qc, user.id)
    if (source === 'grid') {
      // What went in leaves the grid; what failed stays, marked, to be fixed.
      const imported = new Set(valid.map((r) => r.gridIndex))
      const failed = new Map(validated.filter((r) => !r.valid).map((r) => [r.gridIndex, r.issues]))
      const left = grid.flatMap((r, i) => (imported.has(i) ? [] : [{ ...r, issues: failed.get(i) ?? [] }]))
      setGrid(left.some((r) => !gridRowBlank(r)) ? left : [])
    }
    setBusy(false)
    setDone({ added, skipped: validated.length - valid.length })
    setStep('done')
    toast(`${added} expenses imported`, 'success')
  }

  const back = () => {
    if (source === 'grid') {
      const failed = new Map(validated.filter((r) => !r.valid).map((r) => [r.gridIndex, r.issues]))
      setGrid((g) => g.map((r, i) => ({ ...r, issues: failed.get(i) ?? [] })))
    }
    setStep('source')
    setRaw([])
  }

  return (
    <Sheet
      open={open}
      onClose={close}
      size="xl"
      title="Import expenses"
      subtitle={step === 'source' ? 'From a spreadsheet, a paste, or typed straight in' : step === 'review' ? `${validated.length} rows read — ${valid.length} ready, ${validated.length - valid.length} with problems` : undefined}
      footer={
        step === 'review' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={back}>
              {source === 'grid' ? 'Back to edit' : 'Choose another'}
            </Button>
            <span className="flex-1" />
            <Button icon={<Upload className="size-4" />} loading={busy} disabled={!valid.length} onClick={upload}>
              {valid.length ? `Import ${valid.length} row${valid.length === 1 ? '' : 's'}` : 'No valid rows'}
            </Button>
          </div>
        ) : step === 'source' && tab === 'grid' ? (
          <GridFooter grid={grid} onNext={() => accept(gridToRaw(grid), 'grid', 'Fill in at least one row first')} />
        ) : undefined
      }
    >
      {error && (
        <Notice tone="bad" className="mb-4">
          {error}
        </Notice>
      )}

      {step === 'source' && (
        <>
          <Segmented
            className="mb-4"
            value={tab}
            onChange={switchTab}
            options={[
              { value: 'file', label: <span className="inline-flex items-center gap-2"><FileUp className="size-4" /> File or paste</span> },
              { value: 'grid', label: <span className="inline-flex items-center gap-2"><Table2 className="size-4" /> Type them in</span> },
            ]}
          />
          {tab === 'file' ? <FileTab track={track} onFile={onFile} onPaste={onPaste} /> : <Grid rows={grid} setRows={setGrid} track={track} />}
        </>
      )}

      {step === 'review' && (
        <div className="space-y-3">
          {missingTypes.length > 0 && (
            <Notice tone="warn">
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex-1">
                  {missingTypes.length === 1 ? 'One category is' : `${missingTypes.length} categories are`} not in your list: <strong>{missingTypes.join(', ')}</strong>.
                </span>
                <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} loading={busy} onClick={createMissing}>
                  Create {missingTypes.length === 1 ? 'it' : 'them'}
                </Button>
              </div>
            </Notice>
          )}
          <ReviewTable rows={validated} track={track} />
          <p className="text-xs text-ink-3">
            Only rows marked ready are imported.{' '}
            {source === 'grid' ? 'Rows with problems stay in the grid to fix.' : 'Fix the file and import again for the rest.'}
          </p>
        </div>
      )}

      {step === 'done' && done && (
        <div className="flex flex-col items-center py-8 text-center">
          <CheckCircle2 className="size-14 animate-pop text-good" />
          <h3 className="mt-3 text-xl font-medium">Import complete</h3>
          <p className="mt-1 text-ink-2">
            {done.added} expense{done.added === 1 ? '' : 's'} added
            {done.skipped ? `, ${done.skipped} skipped${source === 'grid' ? ' — they are still in the grid' : ''}` : ''}
          </p>
          <div className="mt-5 flex gap-2">
            <Button variant="secondary" onClick={reset}>
              Import more
            </Button>
            <Button onClick={close}>Done</Button>
          </div>
        </div>
      )}
    </Sheet>
  )
}

function loadDraft(key: string): GridRow[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(rows)
      ? rows
          .filter((r) => r && typeof r === 'object')
          .map((r) => ({ date: String(r.date || ''), type: String(r.type || ''), note: String(r.note || ''), amount: String(r.amount || ''), billed: !!r.billed, issues: [] }))
      : []
  } catch {
    return []
  }
}

/* --------------------------------- file ---------------------------------- */

function FileTab({ track, onFile, onPaste }: { track: boolean; onFile: (f: File) => void; onPaste: (t: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [text, setText] = useState('')
  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          const f = e.dataTransfer.files[0]
          if (f) onFile(f)
        }}
        className={cn('flex w-full flex-col items-center gap-2 rounded-3xl border-2 border-dashed px-6 py-10 text-center transition', over ? 'border-brand bg-brand/10' : 'border-line-strong hover:border-brand/50 hover:bg-surface-2')}
      >
        <span className="grid size-14 place-items-center rounded-2xl border border-line bg-surface-2 text-ink-2">
          <FileUp className="size-7" />
        </span>
        <span className="font-medium">Drop a spreadsheet, or tap to choose</span>
        <span className="text-sm text-ink-3">.xlsx, .xls or .csv — an export from this app goes straight back in</span>
        <span className="hidden items-center gap-2 text-sm text-ink-3 md:inline-flex">
          <ClipboardPaste className="size-4" /> Or copy cells in Excel and press Ctrl+V here
        </span>
      </button>
      <input
        ref={input}
        type="file"
        hidden
        accept=".xlsx,.xls,.csv,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onFile(f)
          e.target.value = ''
        }}
      />
      <details className="rounded-2xl border border-line px-4 py-3 md:hidden">
        <summary className="cursor-pointer text-sm font-medium">Paste cells instead</summary>
        <textarea className="field mt-3 h-28 font-mono text-base md:text-xs" placeholder={'Date\tType\tNote\tAmount\n…'} value={text} onChange={(e) => setText(e.target.value)} />
        <Button size="sm" className="mt-2" variant="secondary" disabled={!text.trim()} onClick={() => onPaste(text)}>
          Read pasted cells
        </Button>
      </details>
      <div className="rounded-2xl bg-surface-2 p-4 text-sm text-ink-2">
        <p className="font-medium text-ink">Columns</p>
        <p className="mt-1">
          <code className="text-brand-ink">Date, Type, Note, Amount{track ? ', Billed' : ''}</code> — matched by name, in any order. Dates as 2026-08-05 or 05/08/2026
          {track ? '; Billed as Yes/No' : ''}.
        </p>
      </div>
    </div>
  )
}

/* --------------------------------- grid ---------------------------------- */

function Grid({ rows, setRows, track }: { rows: GridRow[]; setRows: React.Dispatch<React.SetStateAction<GridRow[]>>; track: boolean }) {
  const { names } = useTypes()
  const { expenses } = useExpenses()
  const box = useRef<HTMLDivElement>(null)
  const noteIndex = useMemo(() => {
    const m = new Map<string, { type: string; amount: number }>()
    for (const e of expenses) {
      const k = (e.note ?? '').trim().toLowerCase()
      if (k && !m.has(k)) m.set(k, { type: e.type, amount: e.amount })
    }
    return m
  }, [expenses])
  const notes = useMemo(() => [...new Set(expenses.map((e) => e.note ?? '').filter(Boolean))].slice(0, 300), [expenses])

  const focus = (i: number, field: string, select = false) =>
    requestAnimationFrame(() => {
      const el = box.current?.querySelector<HTMLInputElement>(`[data-row="${i}"] [data-field="${field}"]`)
      el?.focus()
      if (select) el?.select?.()
    })
  const edit = (i: number, patch: Partial<GridRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch, issues: [] } : r)))
  const clone = (i: number) => {
    setRows((rs) => [...rs.slice(0, i + 1), { ...rs[i], issues: [] }, ...rs.slice(i + 1)])
    focus(i + 1, 'note', true)
  }
  const remove = (i: number) => setRows((rs) => rs.filter((_, j) => j !== i))
  const add = () => {
    setRows((rs) => [...rs, blankRow(rs[rs.length - 1])])
    focus(rows.length, 'type')
  }
  // What a known note already says, the way the Add form does — never over a chosen value.
  const guess = (i: number) => {
    const r = rows[i]
    const known = noteIndex.get(r.note.trim().toLowerCase())
    if (!known) return
    edit(i, { type: r.type || (names.includes(known.type) ? known.type : ''), amount: r.amount.trim() ? r.amount : String(known.amount) })
  }
  const onKey = (e: React.KeyboardEvent, i: number, field: string) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
      e.preventDefault()
      clone(i)
    } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault()
      if (i === rows.length - 1) setRows((rs) => [...rs, blankRow(rs[i])])
      focus(i + 1, field === 'date' || field === 'billed' ? 'note' : field)
    }
  }
  const cell = 'h-10 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm outline-none focus:border-brand/60 focus:bg-surface'

  return (
    <div ref={box}>
      <datalist id="import-note-suggestions">
        {notes.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <p className="mb-3 text-sm text-ink-3">
        Fill one row, copy it with <kbd className="rounded border border-line px-1 text-xs">Ctrl D</kbd> or the copy button, and change just the note. <span className="hidden md:inline">Enter moves down.</span> Kept on this device as you type.
      </p>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} data-row={i} className={cn('rounded-2xl border p-2', r.issues.length ? 'border-bad/40 bg-bad/5' : 'border-line')}>
            <div className={cn('grid grid-cols-2 gap-2 md:items-center', track ? 'md:grid-cols-[8.5rem_9rem_1fr_7rem_auto_auto]' : 'md:grid-cols-[8.5rem_9rem_1fr_7rem_auto]')}>
              <input data-field="date" type="date" className={cell} aria-label={`Date, row ${i + 1}`} value={r.date} onChange={(e) => edit(i, { date: e.target.value })} onKeyDown={(e) => onKey(e, i, 'date')} />
              <select data-field="type" className={cell} aria-label={`Type, row ${i + 1}`} value={r.type} onChange={(e) => edit(i, { type: e.target.value })} onKeyDown={(e) => onKey(e, i, 'type')}>
                <option value="">Type…</option>
                {[...names, ...(r.type && !names.includes(r.type) ? [r.type] : [])].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
              <input
                data-field="note"
                className={cn(cell, 'col-span-2 md:col-span-1')}
                placeholder="Note"
                list="import-note-suggestions"
                autoComplete="off"
                maxLength={MAX_NOTE_LENGTH}
                aria-label={`Note, row ${i + 1}`}
                value={r.note}
                onChange={(e) => edit(i, { note: e.target.value })}
                onBlur={() => guess(i)}
                onKeyDown={(e) => onKey(e, i, 'note')}
              />
              <input
                data-field="amount"
                className={cell}
                inputMode="decimal"
                placeholder="₹0"
                autoComplete="off"
                aria-label={`Amount, row ${i + 1}`}
                value={r.amount}
                onChange={(e) => edit(i, { amount: e.target.value })}
                onBlur={(e) => {
                  const v = gridAmount(e.target.value)
                  if (/^\d+(\.\d+)?$/.test(v) && v !== e.target.value.trim()) edit(i, { amount: v })
                }}
                onKeyDown={(e) => onKey(e, i, 'amount')}
              />
              {track && (
                <label className="flex h-10 items-center gap-2 px-1 text-sm text-ink-2">
                  <input data-field="billed" type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={r.billed} onChange={(e) => edit(i, { billed: e.target.checked })} />
                  Billed
                </label>
              )}
              <div className="flex justify-end gap-1">
                <IconButton label={`Copy row ${i + 1} below`} className="size-9" onClick={() => clone(i)}>
                  <Copy className="size-4" />
                </IconButton>
                <IconButton label={`Remove row ${i + 1}`} className="size-9 hover:text-bad" onClick={() => remove(i)}>
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
            </div>
            {r.issues.length > 0 && <p className="mt-2 px-1 text-xs text-bad">{r.issues.join(' · ')}</p>}
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={add}>
          Add row
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={async () => {
            const filled = rows.filter((r) => !gridRowBlank(r)).length
            if (!filled || (await confirmDialog({ title: `Clear all ${filled} rows?`, confirmLabel: 'Clear', danger: true }))) setRows([])
          }}
        >
          Clear
        </Button>
      </div>
    </div>
  )
}

function GridFooter({ grid, onNext }: { grid: GridRow[]; onNext: () => void }) {
  const filled = grid.filter((r) => !gridRowBlank(r))
  const total = filled.reduce((s, r) => {
    const v = parseFloat(gridAmount(r.amount))
    return s + (Number.isFinite(v) && v > 0 ? v : 0)
  }, 0)
  return (
    <div className="flex items-center gap-3">
      <p className="flex-1 text-sm text-ink-2">{filled.length ? <><span className="font-medium">{filled.length}</span> row{filled.length === 1 ? '' : 's'} · <span className="money num">{money(total)}</span></> : 'Nothing filled in yet'}</p>
      <Button disabled={!filled.length} onClick={onNext}>
        Review
      </Button>
    </div>
  )
}

/* -------------------------------- review --------------------------------- */

function ReviewTable({ rows, track }: { rows: ImportRow[]; track: boolean }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-line">
      <div className="max-h-[50dvh] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface-2 text-left text-xs text-ink-3">
            <tr>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2">Note</th>
              <th className="px-3 py-2 text-right">Amount</th>
              {track && <th className="px-3 py-2">Billed</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={cn('border-t border-line align-top', !r.valid && 'bg-bad/5')}>
                <td className="px-3 py-2 whitespace-nowrap">
                  {r.valid ? (
                    <span className="inline-flex items-center gap-1 font-medium text-good"><Check className="size-4" /> Ready</span>
                  ) : (
                    <span className="font-medium text-bad" title={r.issues.join(', ')}>
                      <X className="mr-1 inline size-4" />
                      {r.issues[0]}
                      {r.issues.length > 1 && <span className="font-normal text-ink-3"> +{r.issues.length - 1}</span>}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{r.valid ? r.date : r.displayDate || '—'}</td>
                <td className="px-3 py-2">{r.type || '—'}</td>
                <td className="max-w-64 truncate px-3 py-2">{r.note || '—'}</td>
                <td className="money num px-3 py-2 text-right">{Number.isFinite(r.amount) ? money(r.amount) : '—'}</td>
                {track && <td className="px-3 py-2">{r.billed ? 'Billed' : 'Unbilled'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
