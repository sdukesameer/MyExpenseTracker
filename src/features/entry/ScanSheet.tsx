import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Camera, Hourglass, ImagePlus, Images, Plus, ScanLine, SearchX, Unplug, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { money } from '@/lib/money'
import { MAX_AMOUNT, MAX_NOTE_LENGTH } from '@/lib/config'
import { toast } from '@/lib/toast'
import { Button, Notice, Sheet } from '@/components/ui'
import { blankRow, keptRows, mergeRows, parseRupeesField, probeCloud, readReceipt, scanSummary, SCAN_MAX_SHOTS, type CloudState, type ScanRow, type Tried } from './scan'

export interface ScanResult {
  amount: number
  note: string
  lines: number
}

type Stage =
  | { name: 'pick' }
  | { name: 'reading'; many: boolean }
  | { name: 'unconfigured' }
  | { name: 'busy'; message: string; tried: Tried[]; retryInMs: number; files: File[]; append: boolean }
  | { name: 'failed'; message: string }
  | { name: 'review' }

interface Meta {
  by?: string
  ocr?: boolean
  added?: number
}

let rowKey = 0
const keyed = (r: ScanRow) => ({ ...r, key: ++rowKey })
type KRow = ScanRow & { key: number }

/**
 * Read order screenshots into an editable list, then hand back amount + note.
 * Mount it to open it: every opening starts with an empty list.
 */
export function ScanSheet({ onClose, onApply }: { onClose: () => void; onApply: (r: ScanResult) => void }) {
  const [stage, setStage] = useState<Stage>({ name: 'pick' })
  const [rows, setRows] = useState<KRow[]>([])
  const [meta, setMeta] = useState<Meta>({})
  const [cloud, setCloud] = useState<CloudState>('unknown')
  const [hint, setHint] = useState('')
  const [progress, setProgress] = useState(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const appendRef = useRef(false)
  const rowsRef = useRef(rows)
  useLayoutEffect(() => {
    rowsRef.current = rows
  }, [rows])

  useEffect(() => {
    void probeCloud().then(setCloud)
  }, [])

  const pick = (append: boolean) => {
    appendRef.current = append
    fileInput.current?.click()
  }

  const read = async (files: File[], append: boolean) => {
    setStage({ name: 'reading', many: files.length > 1 })
    setHint('Picking out item names and prices')
    let crept = 0.08
    setProgress(crept)
    // A reassurance, not a measurement: the server walks a chain of providers.
    const creep = setInterval(() => {
      crept = Math.min(0.9, crept + 0.06)
      setProgress(crept)
      if (crept > 0.5) setHint('Still going — trying the next reader')
    }, 1200)
    try {
      const result = await readReceipt(files, setHint)
      clearInterval(creep)
      if (result.kind === 'unconfigured') return setStage({ name: 'unconfigured' })
      if (result.kind === 'busy') return setStage({ name: 'busy', message: result.message, tried: result.tried, retryInMs: result.retryInMs, files, append })
      setProgress(1)
      if (append) {
        const merged = mergeRows(rowsRef.current, result.rows)
        setRows(merged.rows.map((r) => ('key' in r ? (r as KRow) : keyed(r))))
        setMeta({ by: result.by, ocr: result.ocr, added: merged.added })
      } else {
        setRows(result.rows.map(keyed))
        setMeta({ by: result.by, ocr: result.ocr })
      }
      setStage({ name: 'review' })
    } catch (e) {
      clearInterval(creep)
      setStage({ name: 'failed', message: (e as Error).message || String(e) })
    }
  }

  const manual = () => {
    setRows((r) => (r.length ? r : [keyed(blankRow())]))
    setMeta({})
    setStage({ name: 'review' })
  }

  const kept = keptRows(rows)
  const keptTotal = kept.reduce((s, r) => s + r.totalPaise, 0)
  const dropped = rows.filter((r) => !r.on && r.totalPaise > 0)
  const droppedTotal = dropped.reduce((s, r) => s + r.totalPaise, 0)
  const summary = kept.length ? scanSummary(kept, MAX_NOTE_LENGTH) : ''

  const apply = () => {
    if (!kept.length) return toast('Tick at least one line with a name and an amount', 'error')
    onApply({ amount: keptTotal / 100, note: summary, lines: kept.length })
  }

  const update = (key: number, patch: Partial<ScanRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  return (
    <Sheet
      open
      onClose={onClose}
      title="Scan a receipt"
      subtitle="Order screenshots from Zepto, Blinkit, Instamart, BigBasket or Swiggy"
      size="lg"
      footer={
        stage.name === 'review' && rows.length ? (
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="text-ink-3">
                {kept.length} line{kept.length === 1 ? '' : 's'} kept
                {dropped.length > 0 && (
                  <span className="text-bad">
                    {' '}
                    · {dropped.length} dropped (−{money(droppedTotal / 100)})
                  </span>
                )}
              </span>
              <span className="money num text-lg font-medium">{money(keptTotal / 100)}</span>
            </div>
            {keptTotal / 100 > MAX_AMOUNT && <p className="text-xs text-bad">Over the ₹10,00,000 limit — drop some lines</p>}
            <Button size="lg" className="w-full" onClick={apply} disabled={!kept.length || keptTotal / 100 > MAX_AMOUNT}>
              Use these items
            </Button>
          </div>
        ) : undefined
      }
    >
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []).slice(0, SCAN_MAX_SHOTS)
          e.target.value = ''
          if (files.length) void read(files, appendRef.current)
        }}
      />

      {stage.name === 'pick' && (
        <State icon={<Images className="size-6 text-ink-2" />} title="Pick your screenshots">
          <p>Pick more than one if the bill does not fit on a single screen — they are read together as one order</p>
          <Button size="lg" icon={<ImagePlus className="size-4.5" />} onClick={() => pick(false)} className="mt-4">
            Choose screenshots
          </Button>
          <p className="mt-3 text-xs text-ink-3">
            {cloud === 'yes'
              ? 'Screenshots are sent to be read and are not stored. Nothing reaches the form until you have checked the list.'
              : cloud === 'no'
                ? 'No reader is configured on this deploy, so scanning is unavailable. You can still enter the items by hand.'
                : 'Whatever is read comes back as an editable list before anything reaches the form'}
          </p>
          <button type="button" className="mt-2 min-h-11 text-sm font-medium text-brand-ink hover:underline" onClick={manual}>
            Or enter the items by hand
          </button>
        </State>
      )}

      {stage.name === 'reading' && (
        <State icon={<ScanLine className="size-6 text-ink-2" />} title={`Reading ${stage.many ? 'the screenshots' : 'the receipt'}`}>
          <p>{hint}</p>
          <div className="mx-auto mt-4 h-2 w-64 max-w-full overflow-hidden rounded-full bg-surface-3">
            <div className="h-full origin-left bg-brand transition-transform duration-500" style={{ transform: `scaleX(${progress})` }} />
          </div>
        </State>
      )}

      {stage.name === 'unconfigured' && (
        <State icon={<Unplug className="size-6 text-ink-2" />} title="No reader is set up">
          <p>Scanning needs at least one vision model configured on the server. Until then you can enter the items by hand — they are still added up and summarised for you.</p>
          <Button className="mt-4" onClick={manual}>
            Enter the items by hand
          </Button>
        </State>
      )}

      {stage.name === 'busy' && <Busy key={stage.retryInMs + stage.message} stage={stage} onRetry={() => read(stage.files, stage.append)} onManual={manual} />}

      {stage.name === 'failed' && (
        <State icon={<ScanLine className="size-6 text-ink-2" />} title="Could not read that">
          <p>{stage.message}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button variant="secondary" onClick={() => setStage({ name: 'pick' })}>
              Try other screenshots
            </Button>
            <Button variant="ghost" onClick={manual}>
              Enter by hand
            </Button>
          </div>
        </State>
      )}

      {stage.name === 'review' && (
        <div className="space-y-3">
          {meta.ocr && <Notice tone="warn">Read by text recognition, not AI — check every name and price</Notice>}
          {meta.added === 0 && <Notice>Nothing new in those — every line was already on the list</Notice>}
          {!!meta.added && (
            <Notice tone="good">
              Added {meta.added} more line{meta.added === 1 ? '' : 's'}
            </Notice>
          )}
          {meta.by && (
            <p className="text-xs text-ink-3">
              Read by <strong className="text-ink-2">{meta.by}</strong>
            </p>
          )}
          {!rows.length ? (
            <State icon={<SearchX className="size-6 text-ink-2" />} title="No items found">
              <p>The reader could not pick out any priced rows</p>
              <Button className="mt-4" onClick={() => setRows([keyed(blankRow())])}>
                Add items by hand
              </Button>
            </State>
          ) : (
            <>
              <p className="text-sm text-ink-3">Untick anything you do not want, and correct the counts and amounts</p>
              <div className="space-y-2">
                {rows.map((r) => (
                  <div key={r.key} className={cn('flex items-center gap-1 rounded-2xl border border-line bg-surface-2/60 p-1 pl-2', !r.on && 'opacity-50')}>
                    <input type="checkbox" checked={r.on} onChange={(e) => update(r.key, { on: e.target.checked })} aria-label="Include this line" className="size-5 shrink-0 accent-[var(--color-brand)]" />
                    <div className="relative min-w-0 flex-1">
                      <input
                        className="w-full rounded-xl bg-transparent px-2 py-2 outline-none focus:bg-surface"
                        value={r.name}
                        placeholder="What is it?"
                        maxLength={120}
                        aria-label="Item name"
                        onChange={(e) => update(r.key, { name: e.target.value })}
                      />
                      {r.kind === 'fee' && <span className="pointer-events-none absolute top-1/2 right-1 -translate-y-1/2 rounded-md bg-warn/15 px-2 text-[11px] font-medium text-warn">Fee</span>}
                    </div>
                    <label className="flex items-center text-ink-3">
                      ×
                      <input
                        className="w-9 rounded-xl bg-transparent px-1 py-2 text-center text-ink outline-none focus:bg-surface"
                        inputMode="numeric"
                        aria-label="Quantity"
                        defaultValue={r.qty}
                        onChange={(e) => {
                          const q = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10)
                          update(r.key, { qty: q >= 1 && q <= 99 ? q : 1 })
                        }}
                        onBlur={(e) => (e.target.value = String(rowsRef.current.find((x) => x.key === r.key)?.qty ?? 1))}
                      />
                    </label>
                    <input
                      className="num w-20 rounded-xl bg-transparent px-2 py-2 text-right outline-none focus:bg-surface"
                      inputMode="decimal"
                      placeholder="0.00"
                      aria-label="Amount in rupees"
                      defaultValue={r.totalPaise ? (r.totalPaise / 100).toFixed(2) : ''}
                      onChange={(e) => update(r.key, { totalPaise: parseRupeesField(e.target.value) })}
                    />
                    <button
                      type="button"
                      aria-label="Remove this line"
                      className="grid size-9 shrink-0 place-items-center rounded-xl text-ink-3 hover:bg-bad/15 hover:text-bad"
                      onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [keyed(blankRow())]))}
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => setRows((rs) => [...rs, keyed(blankRow())])}>
                  Add a line
                </Button>
                <Button variant="secondary" size="sm" icon={<Camera className="size-4" />} onClick={() => pick(true)}>
                  Add more screenshots
                </Button>
              </div>
              <div className="rounded-2xl bg-surface-2 p-3 text-sm">
                <span className="label">Note</span>
                <span className={summary ? 'text-ink' : 'text-ink-3'}>{summary || 'Nothing ticked yet'}</span>
              </div>
            </>
          )}
        </div>
      )}
    </Sheet>
  )
}

function State({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-2 py-8 text-center">
      <div className="mb-3 grid size-16 place-items-center rounded-3xl bg-surface-2 text-3xl">{icon}</div>
      <h3 className="text-lg font-medium">{title}</h3>
      <div className="mt-1 max-w-sm text-sm text-ink-2">{children}</div>
    </div>
  )
}

function Busy({ stage, onRetry, onManual }: { stage: Extract<Stage, { name: 'busy' }>; onRetry: () => void; onManual: () => void }) {
  const [left, setLeft] = useState(Math.ceil(stage.retryInMs / 1000))
  useEffect(() => {
    if (left <= 0) return
    const t = setTimeout(() => setLeft((l) => l - 1), 1000)
    return () => clearTimeout(t)
  }, [left])
  return (
    <State icon={<Hourglass className="size-6 text-ink-2" />} title={stage.message}>
      {stage.tried.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-left text-xs text-ink-3">
          {stage.tried.map((t, i) => (
            <li key={i}>
              {t.label || t.id} — {t.error || 'failed'}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2">Wait for one of them to come back, or enter the items yourself</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Button disabled={left > 0} onClick={onRetry}>
          {left > 0 ? `Try again in ${left}s` : 'Try again'}
        </Button>
        <Button variant="secondary" onClick={onManual}>
          Enter by hand
        </Button>
      </div>
    </State>
  )
}
