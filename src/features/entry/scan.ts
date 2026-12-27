/* ---------------------------------------------------------------------------
   Receipt scanning — the client of /.netlify/functions/scan

   Every reader is a vision model on the server; providers are tried in turn
   and the first that answers wins. When all fail and OCR.space is configured,
   it is asked in a request of its own, and its rows are labelled "check every
   price". When that fails too, the scanner says so rather than guessing:
   a total wrong by a factor of a hundred is worse than no scan.

   Everything the scanner adds up is integer paise, turned back into rupees
   exactly once on the way into the form.
   --------------------------------------------------------------------------- */

import { supabase } from '@/lib/supabase'
import { MAX_NOTE_LENGTH } from '@/lib/config'

export const SCAN_URL = '/.netlify/functions/scan'
export const SCAN_MAX_SHOTS = 5
const NAME_CAP = 40

export interface ScanRow {
  name: string
  qty: number
  totalPaise: number
  kind: 'item' | 'fee' | string
  on: boolean
}

export const blankRow = (): ScanRow => ({ name: '', qty: 1, totalPaise: 0, kind: 'item', on: true })

/** "Milk Maid ×2 + Potato ×1", collapsing the tail into "+ N more" to fit the note. */
export function scanSummary(rows: Pick<ScanRow, 'name' | 'qty'>[], cap = MAX_NOTE_LENGTH): string {
  const parts = rows.map((r) => {
    const n = r.name.trim()
    return `${n.length > NAME_CAP ? n.slice(0, NAME_CAP - 1).trim() + '…' : n} ×${r.qty}`
  })
  let line = parts.join(' + ')
  if (line.length <= cap) return line
  for (let keep = parts.length - 1; keep >= 1; keep--) {
    const tail = ` + ${parts.length - keep} more`
    line = parts.slice(0, keep).join(' + ')
    if (line.length + tail.length <= cap) return line + tail
  }
  return parts[0].slice(0, cap)
}

/** Rupees as typed → paise. null for anything that is not a positive amount. */
export function toPaise(text: string): number | null {
  const cleaned = String(text).replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const n = parseFloat(cleaned)
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) return null
  return Math.round(n * 100)
}

/** A free-typed amount field: only digits and one point mean anything; 0 when empty. */
export function parseRupeesField(text: string): number {
  const cleaned = String(text ?? '').replace(/[^0-9.]/g, '')
  if (!cleaned || cleaned === '.') return 0
  const parts = cleaned.split('.')
  const norm = parts.length > 1 ? `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}` : parts[0]
  return toPaise(norm) ?? 0
}

export const keptRows = (rows: ScanRow[]) => rows.filter((r) => r.on && r.totalPaise > 0 && r.name.trim())

/** A second batch of the same order: anything already listed at the same price is the overlap. */
export function mergeRows(have: ScanRow[], fresh: ScanRow[]): { rows: ScanRow[]; added: number } {
  const seen = new Set(have.map((r) => `${r.name.toLowerCase()}|${r.totalPaise}`))
  const rows = [...have]
  let added = 0
  for (const r of fresh) {
    const k = `${r.name.toLowerCase()}|${r.totalPaise}`
    if (seen.has(k)) continue
    seen.add(k)
    rows.push(r)
    added++
  }
  return { rows, added }
}

/* ------------------------------ images ----------------------------------- */

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('That file is not an image the browser can read'))
    }
    img.src = url
  })
}

/**
 * Shrink for upload, capped on WIDTH: a receipt screenshot is tall and narrow,
 * and width is where the text is. Quality is traded away before dimensions.
 */
export async function prepareImage(file: File, maxWidth = 1100, maxBytes = 900 * 1024): Promise<Blob> {
  if (!/^image\//.test(file.type || '')) throw new Error('Pick an image file')
  const img = await loadImage(file)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot resize images')
  let dim = maxWidth
  for (let attempt = 0; attempt < 4; attempt++) {
    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    const scale = Math.min(1, dim / w)
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    for (const q of [0.82, 0.7, 0.58, 0.45, 0.34]) {
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', q))
      if (!blob) throw new Error('This browser cannot encode images')
      if (blob.size <= maxBytes) return blob
    }
    dim = Math.round(dim * 0.7)
  }
  throw new Error(`Could not get that picture under ${Math.round(maxBytes / 1024)} KB. Try a simpler image.`)
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onerror = () => reject(new Error('Could not read that image'))
    fr.onload = () => {
      const s = String(fr.result ?? '')
      resolve(s.slice(s.indexOf(',') + 1))
    }
    fr.readAsDataURL(blob)
  })
}

/* ------------------------------ readers ---------------------------------- */

export type CloudState = 'unknown' | 'yes' | 'no'
let cloud: CloudState = 'unknown'

/** Asked once per session: is any reader configured on this deploy? */
export async function probeCloud(): Promise<CloudState> {
  if (cloud !== 'unknown') return cloud
  try {
    const r = await fetch(SCAN_URL, { method: 'GET' })
    const b = r.ok ? await r.json() : { ready: false }
    cloud = b.ready ? 'yes' : 'no'
  } catch {
    /* offline: leave unknown */
  }
  return cloud
}

export interface Tried {
  id?: string
  label?: string
  error?: string
  retryInMs?: number
}

export type ReadResult =
  | { kind: 'rows'; rows: ScanRow[]; by: string; ocr: boolean }
  | { kind: 'unconfigured' }
  | { kind: 'busy'; message: string; tried: Tried[]; retryInMs: number }

export async function readReceipt(files: File[], onStatus?: (s: string) => void): Promise<ReadResult> {
  if (cloud === 'no') return { kind: 'unconfigured' }
  const images: { mime: string; data: string }[] = []
  for (const f of files.slice(0, SCAN_MAX_SHOTS)) images.push({ mime: 'image/jpeg', data: await toBase64(await prepareImage(f)) })

  // The function spends provider quota, so it reads only for a signed-in person.
  const { data } = await supabase.auth.getSession()
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (data.session?.access_token) headers.authorization = `Bearer ${data.session.access_token}`
  const ask = (engine?: string) => fetch(SCAN_URL, { method: 'POST', headers, body: JSON.stringify(engine ? { images, engine } : { images }) })

  let res = await ask()
  if (res.status === 501 || res.status === 404) {
    cloud = 'no'
    return { kind: 'unconfigured' }
  }
  let body = await res.json().catch(() => ({}))
  // A gateway error with no message of ours: the function was stopped mid-read.
  const stopped = (res.status === 502 || res.status === 504) && !body.error
  if (!res.ok && ((body.fallback && body.ocr) || stopped)) {
    onStatus?.('The AI readers are busy — trying text recognition')
    const modelTried: Tried[] = Array.isArray(body.tried) ? body.tried : []
    const ocrRes = await ask('ocr')
    const ocrBody: typeof body = await ocrRes.json().catch(() => ({}))
    if (ocrRes.ok) {
      res = ocrRes
      body = ocrBody
    } else if (stopped && !ocrBody.fallback) throw new Error(ocrBody.error || 'The reader took too long — try again')
    else body = { ...ocrBody, ...body, fallback: true, tried: [...modelTried, ...(Array.isArray(ocrBody.tried) ? ocrBody.tried : [])] }
  }
  if (!res.ok) {
    if (body.fallback) return { kind: 'busy', message: body.error || 'The reader could not be used just now', tried: Array.isArray(body.tried) ? body.tried : [], retryInMs: Number(body.retryInMs) || 0 }
    throw new Error(body.error || 'The reader could not read that')
  }
  cloud = 'yes'
  const got: ScanRow[] = (Array.isArray(body.rows) ? body.rows : []).map((r: Partial<ScanRow>) => ({
    name: String(r.name ?? ''),
    qty: Number(r.qty) >= 1 ? Math.min(99, Math.round(Number(r.qty))) : 1,
    totalPaise: Math.max(0, Math.round(Number(r.totalPaise) || 0)),
    kind: r.kind === 'fee' ? 'fee' : 'item',
    on: true,
  }))
  if (!got.length) return { kind: 'busy', message: 'No reader could find anything in those images', tried: Array.isArray(body.tried) ? body.tried : [], retryInMs: 0 }
  return { kind: 'rows', rows: got, by: String(body.by ?? ''), ocr: !!body.ocr }
}
