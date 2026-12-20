import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BellRing, Check, ChevronDown, Link2, MessageSquareText, X } from 'lucide-react'
import { useUser } from '@/lib/auth'
import { useExpenses, useTypes } from '@/lib/data'
import { formatDate, relativeDay } from '@/lib/dates'
import { money } from '@/lib/money'
import { openAdd } from '@/lib/ui-store'
import { setAppBadge } from '@/lib/pwa'
import { toast } from '@/lib/toast'
import { confirmDialog } from '@/lib/confirm'
import { cn } from '@/lib/cn'
import { CategoryIcon, Money } from '@/components/ui'
import { syncPush } from '@/features/notifications/push'
import {
  ago, captureTitle, dismissCapture, lastHeard, linkCapture, sendToCapture, SOURCES, useCaptureSeen, useInbox,
  type CapturedRow, type CaptureMemory,
} from './api'
import type { Expense } from '@/lib/types'

/* The URL a launch arrived with: ?capture=<id> from a tapped notification,
   ?share_text= from the share sheet. Read once per page load, before anything
   rewrites the URL. */
const launch = (() => {
  const p = new URLSearchParams(window.location.search)
  const id = p.get('capture')
  const shared = [p.get('share_title'), p.get('share_text'), p.get('share_url')].filter(Boolean).join('\n').trim()
  return { captureId: id && /^\d+$/.test(id) ? Number(id) : null, shared: shared || null, handled: false }
})()

function useLaunchParams(rows: CapturedRow[], ready: boolean, fill: (c: CapturedRow) => void, onFocus: (id: number) => void) {
  const user = useUser()
  const navigate = useNavigate()
  useEffect(() => {
    if (launch.handled || (!launch.captureId && !launch.shared)) return
    if (launch.captureId && !ready) return
    launch.handled = true
    const p = new URLSearchParams(window.location.search)
    for (const k of ['capture', 'share_title', 'share_text', 'share_url']) p.delete(k)
    const rest = p.toString()
    navigate({ pathname: window.location.pathname, search: rest ? `?${rest}` : '' }, { replace: true })

    if (launch.captureId) {
      const row = rows.find((r) => r.id === launch.captureId)
      if (row) fill(row)
      else toast('That payment has already been filed or dismissed', 'info')
    }
    if (launch.shared) {
      // A link can carry ?share_text= too, so nothing is filed without a yes:
      // otherwise anyone could drop a fake "bank alert" into your inbox.
      const shared = launch.shared
      void confirmDialog({
        title: 'Read this shared message?',
        message: `${shared.length > 280 ? shared.slice(0, 280) + '…' : shared}\n\nIf it is a payment, it joins your payments to file. Nothing is added to your expenses until you confirm it there.`,
        confirmLabel: 'Read it',
      }).then((ok) => {
        if (!ok) return
        void sendToCapture(user.id, shared, 'share').then((r) => {
          toast(r.message, r.ok && r.captured ? 'success' : r.ok ? 'info' : 'error', { duration: 6000 })
          if (r.captured && r.id) onFocus(r.id)
        })
      })
    }
  }, [rows, ready, fill, onFocus, navigate, user.id])
}

/** Home card: payments picked up from bank messages, waiting for a note. */
export function CaptureInbox() {
  const user = useUser()
  const { names } = useTypes()
  const { expenses } = useExpenses()
  const { items, available, isLoading } = useInbox(names, expenses)
  const { seen } = useCaptureSeen(available)
  const [focusId, setFocusId] = useState<number | null>(null)
  const [open, setOpen] = useState(true)

  // This device's notifications follow whoever is signed in.
  const synced = useRef<string | null>(null)
  useEffect(() => {
    if (synced.current === user.id) return
    synced.current = user.id
    void syncPush()
  }, [user.id])

  // The number on the app icon.
  useEffect(() => {
    if (available) setAppBadge(items.length)
  }, [available, items.length])

  const fill = (c: CapturedRow, guess?: CaptureMemory) => {
    openAdd({
      amount: c.amount,
      date: c.txn_date,
      type: guess?.type || undefined,
      note: guess?.note || '',
      captureId: c.id,
      source: `${money(c.amount)}${c.merchant ? ` at ${c.merchant}` : ''} from your bank, ${formatDate(c.txn_date)}`,
    })
  }
  useLaunchParams(items.map((i) => i.capture), available && !isLoading, (c) => fill(c, items.find((i) => i.capture.id === c.id)?.guess), setFocusId)

  if (!available || !items.length) return null
  const last = lastHeard(seen)

  return (
    <section className="card animate-rise overflow-hidden border-warn/25">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 bg-warn/8 px-4 py-3.5 text-left sm:px-5" aria-expanded={open}>
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-warn/15 text-warn">
          <BellRing className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{items.length === 1 ? '1 payment to file' : `${items.length} payments to file`}</span>
          <span className="block truncate text-xs text-ink-3">
            From your bank's messages{last ? ` · last heard ${ago(last.at)} via ${SOURCES[last.source] ?? last.source}` : ''}
          </span>
        </span>
        <ChevronDown className={cn('size-5 text-ink-3 transition', !open && '-rotate-90')} />
      </button>
      {open && (
        <ul className="divide-y divide-line">
          {items.map(({ capture, guess, match }) => (
            <CaptureItem key={capture.id} capture={capture} guess={guess} match={match} focused={focusId === capture.id} onFile={() => fill(capture, guess)} />
          ))}
        </ul>
      )}
    </section>
  )
}

function CaptureItem({ capture, guess, match, focused, onFile }: { capture: CapturedRow; guess: CaptureMemory; match: Expense | null; focused: boolean; onFile: () => void }) {
  const [raw, setRaw] = useState(false)
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [focused])
  const meta = [relativeDay(capture.txn_date), capture.account, capture.source === 'test' ? 'test' : ''].filter(Boolean).join(' · ')

  return (
    <li ref={ref} className={cn('px-4 py-3.5 sm:px-5', focused && 'bg-brand/10')}>
      <div className="flex items-center gap-3">
        {guess.type ? (
          <CategoryIcon name={guess.type} />
        ) : (
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-surface-2 text-lg" aria-hidden>
            🏦
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">
            <Money value={capture.amount} /> · {captureTitle(capture)}
          </p>
          <p className="truncate text-xs text-ink-3">{meta}</p>
          <p className="mt-0.5 truncate text-xs text-ink-2">
            {guess.note || guess.type ? (
              <>
                Looks like {guess.type && <strong className="text-ink">{guess.type}</strong>}
                {guess.note && <> · “{guess.note}”</>}
              </>
            ) : (
              'What was it for?'
            )}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <button
            type="button"
            onClick={onFile}
            aria-label={`File ${money(capture.amount)} at ${captureTitle(capture)}`}
            title="Finish it in the Add form"
            className="grid size-10 place-items-center rounded-2xl bg-good/15 text-good transition hover:bg-good/25 active:scale-95"
          >
            <Check className="size-5" />
          </button>
          <button
            type="button"
            onClick={() => dismissCapture(capture)}
            aria-label="Not an expense"
            title="Not an expense (a transfer, say)"
            className="grid size-10 place-items-center rounded-2xl bg-surface-2 text-ink-3 transition hover:bg-bad/15 hover:text-bad active:scale-95"
          >
            <X className="size-5" />
          </button>
        </div>
      </div>
      {match && (
        <div className="mt-2.5 flex items-center gap-2 rounded-2xl border border-info/25 bg-info/8 px-3 py-2 text-xs">
          <Link2 className="size-4 shrink-0 text-info" />
          <span className="min-w-0 flex-1 text-ink-2">
            Already logged? “{match.note || match.type}” <span className="money">{money(match.amount)}</span> on {formatDate(match.date)}
          </span>
          <button type="button" onClick={() => linkCapture(capture, match)} className="shrink-0 rounded-xl bg-info/15 px-2.5 py-1 font-semibold text-info hover:bg-info/25">
            Same one
          </button>
        </div>
      )}
      {capture.raw_text && (
        <div className="mt-2">
          <button type="button" onClick={() => setRaw(!raw)} className="inline-flex items-center gap-1 text-xs font-medium text-ink-3 hover:text-ink-2" aria-expanded={raw}>
            <MessageSquareText className="size-3.5" /> {raw ? 'Hide the message' : 'The message'}
          </button>
          {raw && <p className="mt-1.5 rounded-xl bg-surface-2 p-2.5 font-mono text-xs break-words whitespace-pre-wrap text-ink-2">{capture.raw_text}</p>}
        </div>
      )}
    </li>
  )
}
