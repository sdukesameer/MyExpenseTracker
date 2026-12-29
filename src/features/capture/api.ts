/* ---------------------------------------------------------------------------
   Auto-capture — the bank tells the app, the app asks what it was for

   A phone automation or the Gmail script forwards each bank alert to
   netlify/functions/capture.mjs, which reads the amount, shop and date with
   plain patterns and keeps a pending row in captured_expenses. Nothing is
   filed by itself: ✓ on a payment opens the Add sheet prefilled, and saving
   it there calls settleCapture() to close the payment against the expense.

   Needs supabase/capture.sql. Until it has run every query here reports
   `available: false` and the UI says what to run.
   --------------------------------------------------------------------------- */

import { useEffect, useMemo } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useUser } from '@/lib/auth'
import { addDaysISO, formatDate, todayISO } from '@/lib/dates'
import { money } from '@/lib/money'
import { toast } from '@/lib/toast'
import type { Expense } from '@/lib/types'
import { cleanMerchant, shopKey, shopName } from './shops'

export const CAPTURE_URL = '/.netlify/functions/capture'
/** A hand-logged expense this close (same amount, ±1 day) is offered as "Same one". */
export const MATCH_DAYS = 1

export interface CapturedRow {
  id: number
  amount: number
  txn_date: string
  merchant: string
  account: string
  source: string
  raw_text: string
  status: 'pending' | 'added' | 'dismissed'
  note: string | null
  type: string | null
  created_at: string
}

export interface CaptureMemory {
  note: string
  type: string
}

export const captureKeys = {
  pending: (uid: string) => ['capture', 'pending', uid] as const,
  memory: (uid: string) => ['capture', 'memory', uid] as const,
  seen: (uid: string) => ['capture', 'seen', uid] as const,
  key: (uid: string) => ['capture', 'key', uid] as const,
}

const missingTable = (message: string) => /relation|does not exist|schema cache|could not find/i.test(message)

/* The query client, remembered by the hooks, so settleCapture() — called from
   the Add sheet, outside this feature — can refresh the inbox. */
let qcRef: QueryClient | null = null
let uidRef: string | null = null

/** Pending payments, newest transaction first. */
export function useCaptured() {
  const user = useUser()
  const qc = useQueryClient()
  useEffect(() => {
    qcRef = qc
    uidRef = user.id
  }, [qc, user.id])
  const q = useQuery({
    queryKey: captureKeys.pending(user.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('captured_expenses')
        .select('*')
        .eq('user_id', user.id)
        .eq('status', 'pending')
        .order('txn_date', { ascending: false })
        .limit(50)
      if (error) {
        if (missingTable(error.message)) return { available: false, rows: [] as CapturedRow[] }
        throw error
      }
      return { available: true, rows: (data as CapturedRow[]).map((r) => ({ ...r, amount: Number(r.amount), merchant: cleanMerchant(r.merchant) })) }
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })
  return { rows: q.data?.rows ?? [], available: q.data?.available ?? false, isLoading: q.isLoading, refetch: q.refetch }
}

/** What each shop was called last time: SWIGGY → { note: 'Lunch', type: 'Food' }. */
export function useCaptureMemory(enabled: boolean) {
  const user = useUser()
  const q = useQuery({
    queryKey: captureKeys.memory(user.id),
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('captured_expenses')
        .select('merchant, note, type, resolved_at')
        .eq('user_id', user.id)
        .eq('status', 'added')
        .order('resolved_at', { ascending: false })
        .limit(300)
      const memory = new Map<string, CaptureMemory>()
      if (error) return memory
      for (const row of data as { merchant: string; note: string | null; type: string | null }[]) {
        const key = shopKey(cleanMerchant(row.merchant))
        if (key && row.note && !memory.has(key)) memory.set(key, { note: row.note, type: row.type || '' })
      }
      return memory
    },
    staleTime: 5 * 60_000,
  })
  return q.data ?? new Map<string, CaptureMemory>()
}

/** An expense already typed in by hand that looks like this payment. Offered, never assumed. */
export function findMatch(capture: Pick<CapturedRow, 'amount' | 'txn_date'>, expenses: Expense[]): Expense | null {
  const from = addDaysISO(capture.txn_date, -MATCH_DAYS)
  const to = addDaysISO(capture.txn_date, MATCH_DAYS)
  return expenses.find((e) => !e.pending && Math.abs(e.amount - capture.amount) < 0.005 && e.date >= from && e.date <= to) ?? null
}

/**
 * One of your own types named in the bank's message: "Instamart" in "Spent Rs
 * 500 on your Swiggy HDFC Credit Card at INSTAMART". Scored, because a message
 * can name two: the shop beats the card. A name right before "card", "bank" or
 * "a/c" is the card or the account, never the shop.
 */
export function typeFromText(capture: Pick<CapturedRow, 'merchant' | 'raw_text'>, types: string[]): string {
  const merchant = String(capture.merchant || '')
  const text = String(capture.raw_text || '')
  const squash = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '')
  const hits: { name: string; score: number; start: number; end: number }[] = []
  for (const name of types) {
    const wanted = squash(name)
    if (wanted.length < 3) continue
    const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')
    const pattern = new RegExp('(^|[^a-z0-9])' + escaped + '(?=$|[^a-z0-9])', 'gi')
    let score = 0
    let start = -1
    let end = -1
    if (merchant && (pattern.test(merchant) || squash(merchant).includes(wanted))) score = 100
    pattern.lastIndex = 0
    for (const found of text.matchAll(pattern)) {
      const from = (found.index ?? 0) + found[1].length
      const to = (found.index ?? 0) + found[0].length
      const after = text.slice(to, to + 30)
      const before = text.slice(Math.max(0, from - 14), from)
      if (/^\s*(?:[a-z]+\s+){0,2}(?:bank|credit|debit|card|a\/c|acct|account|wallet)\b/i.test(after)) continue
      const here = 10 + (/\b(?:at|to|towards|on|for|merchant|info)[:\s]*$/i.test(before) ? 20 : 0)
      if (here > score || start < 0) {
        score = Math.max(score, here)
        start = from
        end = to
      }
    }
    if (score) hits.push({ name, score: score + wanted.length / 100, start, end })
  }
  // "at Swiggy Instamart": the second, more specific type inherits the first's standing.
  for (const a of hits)
    for (const b of hits)
      if (a !== b && a.end > -1 && b.start > a.end - 1 && b.start - a.end <= 2) b.score = Math.max(b.score, a.score + 1)
  hits.sort((a, b) => b.score - a.score)
  return hits[0]?.name ?? ''
}

/** The type you filed this shop's name under before, from your own notes. */
function typeFromHistory(merchant: string, expenses: Expense[]): string {
  const words = merchant.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3)
  if (!words.length) return ''
  for (const e of expenses) {
    const note = (e.note || '').toLowerCase()
    if (words.some((w) => note.includes(w))) return e.type
  }
  return ''
}

const OFFICE_BEFORE = 13

/**
 * Uber, Ola and Rapido: the same shop, but two different expenses. The first
 * ride of a weekday, begun before 1 pm, is the trip to work: Office, noted with
 * the company's name. Any other ride is Transport, with the note left for where
 * it went. null when it is not a ride, or neither type is on the list.
 */
export function guessRide(capture: CapturedRow, types: string[], expenses: Expense[]): CaptureMemory | null {
  const merchant = String(capture.merchant || '').trim()
  const company = shopName(merchant)
  if (!/^(?:uber|ola|rapido)$/i.test(company)) return null
  const office = types.find((t) => /^(?:office|work|commute)$/i.test(t))
  const transport = types.find((t) => /^(?:transport|travel)$/i.test(t))
  if (!office && !transport) return null
  // The bank's "UBER INDIA SYSTEMS" with no receipt may be an Uber Cash top-up.
  if (company === 'Uber' && merchant.toLowerCase() !== 'uber') return { note: '', type: '' }

  const weekday = new Date(`${capture.txn_date}T00:00:00Z`).getUTCDay() % 6 !== 0
  const hour = rideHour(capture)
  const been = expenses.some((e) => e.date === capture.txn_date && e.type === office && /\b(?:uber|ola|rapido)\b/i.test(e.note || ''))
  if (office && weekday && !been && (hour === null || hour < OFFICE_BEFORE)) return { note: company, type: office }
  return { note: '', type: transport ?? '' }
}

/** The hour in India the ride began: from the receipt, else when the bank's alert arrived that same day. */
function rideHour(capture: CapturedRow): number | null {
  const told = String(capture.raw_text || '').split(/\btrip details\b|\btime of ride\b/i)[1]
  const clock = told?.match(/\b(\d{1,2}):\d{2}(?:\s*([ap])m)?\b/i)
  if (clock) return clock[2] ? (Number(clock[1]) % 12) + (clock[2].toLowerCase() === 'p' ? 12 : 0) : Number(clock[1])
  const came = new Date(capture.created_at)
  if (Number.isNaN(came.getTime())) return null
  if (came.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) !== capture.txn_date) return null
  return Number(came.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).slice(0, 2))
}

/** Best guess at a payment: last time's note and type for this shop, a type named in the message, then history. */
export function guessCapture(
  capture: CapturedRow,
  types: string[],
  memory: Map<string, CaptureMemory>,
  expenses: Expense[],
  names: Record<string, string> = {},
): CaptureMemory {
  const ride = guessRide(capture, types, expenses)
  if (ride) return ride
  const merchant = String(capture.merchant || '').trim()
  const known = merchant ? shopName(merchant, names) : ''
  const remembered = merchant ? (memory.get(shopKey(merchant)) ?? memory.get(shopKey(known))) : undefined
  if (remembered) return { note: remembered.note, type: types.includes(remembered.type) ? remembered.type : '' }
  const named = typeFromText({ ...capture, merchant: known }, types)
  if (named) return { note: '', type: named }
  const past = known ? typeFromHistory(known, expenses) : ''
  return { note: '', type: types.includes(past) ? past : '' }
}

export const captureTitle = (c: Pick<CapturedRow, 'merchant'>, names?: Record<string, string>) => shopName(String(c.merchant || ''), names) || 'Payment'

/* ------------------------------- writes ---------------------------------- */

async function refresh() {
  if (!qcRef || !uidRef) return
  await Promise.all([
    qcRef.invalidateQueries({ queryKey: captureKeys.pending(uidRef) }),
    qcRef.invalidateQueries({ queryKey: captureKeys.memory(uidRef) }),
  ])
}

async function close(id: number, patch: Record<string, unknown>) {
  // Take it off the card at once, so a filed payment does not flash back.
  if (qcRef && uidRef)
    qcRef.setQueryData<{ available: boolean; rows: CapturedRow[] }>(captureKeys.pending(uidRef), (old) =>
      old ? { ...old, rows: old.rows.filter((r) => r.id !== id) } : old,
    )
  const { error } = await supabase.from('captured_expenses').update(patch).eq('id', id)
  await refresh()
  return error
}

/**
 * Close captured payment `captureId` as filed by `expense`. Called by the Add
 * sheet after saving. A queued (offline) expense has no server id yet, so the
 * link is left empty; the payment still closes.
 */
export async function settleCapture(captureId: number, expense: Expense): Promise<void> {
  const error = await close(captureId, {
    status: 'added',
    expense_id: typeof expense.id === 'number' ? expense.id : null,
    note: expense.note || null,
    type: expense.type || null,
    resolved_at: new Date().toISOString(),
  })
  // The expense is saved; only the reminder failed to clear. Say so, or it looks like it needs filing twice.
  if (error) toast('Saved, but the payment is still listed — dismiss it by hand', 'warning')
}

/** It is the expense you already typed in: link them, add nothing. */
export async function linkCapture(capture: CapturedRow, expense: Expense) {
  const error = await close(capture.id, {
    status: 'added',
    expense_id: typeof expense.id === 'number' ? expense.id : null,
    note: expense.note || null,
    type: expense.type || null,
    resolved_at: new Date().toISOString(),
  })
  toast(error ? `Could not link it: ${error.message}` : 'Matched to what you already logged', error ? 'error' : 'success')
}

/** Put a filed or dismissed payment back on Home. */
export async function reopenCapture(id: number) {
  const { error } = await supabase.from('captured_expenses').update({ status: 'pending', expense_id: null, resolved_at: null }).eq('id', id)
  await refresh()
  if (error) toast(`Could not bring it back: ${error.message}`, 'error')
}

/** The bank named no shop: keep the one you typed on the payment itself. */
export async function nameCapture(id: number, merchant: string): Promise<boolean> {
  const { error } = await supabase.from('captured_expenses').update({ merchant }).eq('id', id)
  await refresh()
  if (error) toast(`Could not save the name: ${error.message}`, 'error')
  return !error
}

/** Not an expense (a transfer to yourself, say). With Undo. */
export async function dismissCapture(capture: CapturedRow, title = captureTitle(capture)) {
  const error = await close(capture.id, { status: 'dismissed', resolved_at: new Date().toISOString() })
  if (error) return toast(`Could not dismiss it: ${error.message}`, 'error')
  toast(`Dismissed ${money(capture.amount)} · ${title}`, 'info', {
    action: {
      label: 'Undo',
      onClick: () => void reopenCapture(capture.id),
    },
  })
}

/* ---------------------------- key & status -------------------------------- */

export function newCaptureKey(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  let text = ''
  bytes.forEach((b) => (text += String.fromCharCode(b)))
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** The capture key, made on first use. null when the migration has not run. */
export async function ensureCaptureKey(uid: string): Promise<string | null> {
  const { data, error } = await supabase.from('capture_keys').select('key').eq('user_id', uid).maybeSingle()
  if (error) return null
  if (data?.key) return data.key as string
  const key = newCaptureKey()
  const { error: e } = await supabase.from('capture_keys').upsert([{ user_id: uid, key }], { onConflict: 'user_id' })
  return e ? null : key
}

export async function rotateCaptureKey(uid: string): Promise<string | null> {
  const key = newCaptureKey()
  const { error } = await supabase.from('capture_keys').upsert([{ user_id: uid, key, created_at: new Date().toISOString() }], { onConflict: 'user_id' })
  if (error) {
    toast(`Could not make a new key: ${error.message}`, 'error')
    return null
  }
  return key
}

export interface CaptureStatus {
  deployed: boolean
  ready?: boolean
  push?: boolean
  pushKey?: string | null
}

let statusPromise: Promise<CaptureStatus> | null = null
/** GET on the function: is it deployed, configured, and what is the VAPID public key. */
export function fetchCaptureStatus(force = false): Promise<CaptureStatus> {
  if (statusPromise && !force) return statusPromise
  statusPromise = (async () => {
    try {
      const res = await fetch(CAPTURE_URL, { method: 'GET' })
      const type = res.headers.get('content-type') || ''
      if (!res.ok || !type.includes('json')) return { deployed: false }
      const body = await res.json()
      return { deployed: true, ready: !!body.ready, push: !!body.push, pushKey: typeof body.pushKey === 'string' ? body.pushKey : null }
    } catch {
      return { deployed: false }
    }
  })()
  return statusPromise
}

export interface SendResult {
  ok: boolean
  captured?: boolean
  id?: number
  message: string
}

/** Send one message through the same door a phone uses (paste, share, sample). */
export async function sendToCapture(uid: string, text: string, source: 'paste' | 'share' | 'test'): Promise<SendResult> {
  const key = await ensureCaptureKey(uid)
  if (!key) return { ok: false, message: 'Auto-capture is not set up yet — run supabase/capture.sql first' }
  let res: Response
  try {
    res = await fetch(CAPTURE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ text: text.slice(0, 5000), source }),
    })
  } catch {
    return { ok: false, message: 'Could not reach the capture service. Check your connection.' }
  }
  if (res.status === 404) return { ok: false, message: 'The capture function is not deployed on this site yet' }
  const body = await res.json().catch(() => ({}) as Record<string, unknown>)
  if (!res.ok) return { ok: false, message: String(body.error || `The capture service answered ${res.status}`) }
  if (body.captured)
    return {
      ok: true,
      captured: true,
      id: Number(body.id),
      message:
        `Captured ${money(body.amount)}${body.merchant ? ` · ${body.merchant}` : ''} on ${formatDate(String(body.date))}` +
        (body.pushed ? ` — a notification went to ${body.pushed} device${body.pushed === 1 ? '' : 's'}` : ''),
    }
  return { ok: true, captured: false, message: body.duplicate ? 'Already captured — that message came in before' : `Not captured: ${body.reason || 'it does not look like a payment'}` }
}

/** A made-up ₹1 payment with a fresh reference, so it is never a duplicate. */
export function sampleMessage(): string {
  const ref = String(Date.now()).slice(-12)
  const [y, m, d] = todayISO().split('-')
  return `Sent Rs.1.00\nFrom HDFC Bank A/C *0000\nTo TEST SHOP\nOn ${d}/${m}/${y.slice(-2)}\nRef ${ref}\nThis is a test from Expenses`
}

/* -------------------------- "is it working?" ------------------------------ */

export const SOURCES: Record<string, string> = {
  sms: 'SMS',
  email: 'Gmail',
  share: 'Shared to the app',
  paste: 'Pasted here',
  test: 'Test sample',
  api: 'Other',
}
/** Forwarders that run by themselves. A paste proves the site works, not that anything forwards. */
export const AUTOMATIC = ['sms', 'email', 'api']

export type Seen = Record<string, { at: string; result: string }>

/** When each forwarder was last heard from: capture_keys.last_seen plus captured rows. */
export function useCaptureSeen(enabled: boolean) {
  const user = useUser()
  const q = useQuery({
    queryKey: captureKeys.seen(user.id),
    enabled,
    queryFn: async (): Promise<Seen> => {
      const seen: Seen = {}
      const note = (source: string, at: string | undefined, result?: string) => {
        if (!source || !at) return
        if (!seen[source] || new Date(at) > new Date(seen[source].at)) seen[source] = { at, result: result || '' }
      }
      const [keys, rows] = await Promise.all([
        supabase.from('capture_keys').select('*').eq('user_id', user.id).maybeSingle(),
        supabase.from('captured_expenses').select('source, created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(200),
      ])
      for (const r of (rows.data ?? []) as { source: string; created_at: string }[]) note(r.source, r.created_at, 'captured')
      const last = (keys.data as { last_seen?: Record<string, { at?: string; result?: string }> } | null)?.last_seen
      if (last && typeof last === 'object') for (const [source, entry] of Object.entries(last)) note(source, entry?.at, entry?.result)
      return seen
    },
    staleTime: 30_000,
  })
  return { seen: q.data ?? {}, isLoading: q.isLoading, refetch: q.refetch }
}

export function lastHeard(seen: Seen): ({ source: string } & Seen[string]) | null {
  let last: ({ source: string } & Seen[string]) | null = null
  for (const source of AUTOMATIC) {
    const entry = seen[source]
    if (entry && (!last || new Date(entry.at) > new Date(last.at))) last = { source, ...entry }
  }
  return last
}

export function ago(iso: string): string {
  const then = new Date(iso)
  const minutes = Math.round((Date.now() - then.getTime()) / 60000)
  if (!Number.isFinite(minutes)) return ''
  if (minutes < 2) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`
  const day = then.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  return day === addDaysISO(todayISO(), -1) ? 'yesterday' : `on ${formatDate(day)}`
}

export function resultText(result: string): string {
  if (result === 'captured') return 'payment captured'
  if (result === 'duplicate') return 'already had it'
  if (result === 'test ping') return 'connection test'
  if (result.startsWith('ignored: ')) return `not a payment (${result.slice(9)})`
  return result
}

/** The pending list plus the matching hints, ready to render. */
export function useInbox(types: string[], expenses: Expense[], names: Record<string, string>) {
  const { rows, available, isLoading } = useCaptured()
  const memory = useCaptureMemory(available && rows.length > 0)
  const items = useMemo(
    () => rows.map((r) => ({ capture: r, guess: guessCapture(r, types, memory, expenses, names), match: findMatch(r, expenses) })),
    [rows, types, memory, expenses, names],
  )
  return { items, available, isLoading }
}
