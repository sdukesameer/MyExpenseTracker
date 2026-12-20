/* ---------------------------------------------------------------------------
   Import: rows from a file, a paste from Excel, or the type-it-in grid all
   become the same column-name objects ({ Date, Type, Note, Amount, Billed })
   and are judged by one validator. Same names and order as the export, so a
   file that came out of the app goes straight back in; columns are matched
   by name, so any order works.
   --------------------------------------------------------------------------- */

import { daysInMonth, pad2, splitISO, toAppDateISO } from '@/lib/dates'
import { MAX_AMOUNT, MAX_NOTE_LENGTH } from '@/lib/config'

export const BASE_HEADERS = ['Date', 'Type', 'Note', 'Amount'] as const
export const BILLED_HEADER = 'Billed'
/** What older templates called it. */
export const BILLED_ALIASES = ['Billed', 'Billed/Unbilled']

export type RawRow = Record<string, unknown>

export interface ImportRow {
  note: string
  type: string
  amount: number
  date: string
  displayDate: string
  billed: boolean
  valid: boolean
  issues: string[]
  /** A type the account does not have yet — the review offers to create it. */
  unknownType?: string
  /** Where the row came from in the grid, so a failed one can be marked there. */
  gridIndex?: number
}

export const normalizeTypeKey = (v: unknown) => String(v ?? '').replace(/[^a-zA-Z]/g, '').toLowerCase()

/** '5/8/2026', '05-08-2026', '5.8.2026' → '2026-08-05' (day first, as written in India). */
export function parseDDMMYYYY(raw: unknown): string | null {
  const m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(String(raw ?? '').trim())
  if (!m) return null
  const day = +m[1], month = +m[2], year = +m[3]
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null
  return `${year}-${pad2(month)}-${pad2(day)}`
}

function parseISODate(raw: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.slice(0, 10))) return null
  const p = splitISO(raw)!
  if (p.month < 1 || p.month > 12 || p.day < 1 || p.day > daysInMonth(p.year, p.month)) return null
  return raw.slice(0, 10)
}

/** Which required columns are missing from a header row. */
export function missingHeaders(headers: string[], trackBilling: boolean): string[] {
  const have = new Set(headers.map((h) => h.trim()))
  const missing: string[] = BASE_HEADERS.filter((h) => !have.has(h))
  if (trackBilling && !BILLED_ALIASES.some((a) => have.has(a))) missing.push(BILLED_HEADER)
  return missing
}

/** Trim the keys of a parsed row, so ' Note ' in a header still matches. */
export function cleanKeys(row: RawRow): RawRow {
  const out: RawRow = {}
  for (const [k, v] of Object.entries(row)) out[k.trim()] = v
  return out
}

export function validateImportRow(raw: RawRow, validTypes: string[], trackBilling: boolean): ImportRow {
  const note = String(raw.Note ?? '').trim()
  const typeInput = String(raw.Type ?? '').trim()
  const amountRaw = String(raw.Amount ?? '').trim().replace(/[,\s₹]/g, '')
  const dateCell = raw.Date
  // A spreadsheet cell can arrive as a Date; keep it on the day the sheet showed.
  const dateRaw = dateCell instanceof Date ? toAppDateISO(dateCell) : String(dateCell ?? '').trim()
  const billedRaw = String(BILLED_ALIASES.map((n) => raw[n]).find((v) => v !== undefined && v !== '') ?? '').trim().toLowerCase()

  const issues: string[] = []
  if (!note) issues.push('Missing note')
  if (note.length > MAX_NOTE_LENGTH) issues.push('Note is too long')

  let matched: string | null = null
  let unknownType: string | undefined
  if (!typeInput) issues.push('Missing type')
  else {
    const key = normalizeTypeKey(typeInput)
    matched = validTypes.find((t) => normalizeTypeKey(t) === key) ?? null
    if (!matched) {
      issues.push(`Unknown type "${typeInput}"`)
      unknownType = typeInput
    }
  }

  let amount = NaN
  if (!amountRaw) issues.push('Missing amount')
  else if (!/^\d+(\.\d{1,2})?$/.test(amountRaw)) issues.push('Amount must be a number, with at most two decimal places')
  else {
    amount = Math.round(parseFloat(amountRaw) * 100) / 100
    if (amount <= 0) issues.push('Amount must be above zero')
    else if (amount > MAX_AMOUNT) issues.push('Amount exceeds ₹10,00,000')
  }

  const isoDate = parseISODate(dateRaw) ?? parseDDMMYYYY(dateRaw)
  if (!isoDate) issues.push('Invalid date (use YYYY-MM-DD or DD/MM/YYYY)')

  let billed = false
  if (trackBilling) {
    if (['billed', 'yes', 'true', 'y'].includes(billedRaw)) billed = true
    else if (['unbilled', 'no', 'false', 'n'].includes(billedRaw)) billed = false
    else issues.push('Billed must be Yes/No or Billed/Unbilled')
  }

  return {
    note,
    type: matched ?? typeInput,
    amount,
    date: isoDate ?? dateRaw,
    displayDate: dateRaw,
    billed,
    valid: issues.length === 0,
    issues,
    unknownType,
    gridIndex: typeof raw.gridIndex === 'number' ? raw.gridIndex : undefined,
  }
}

/** Distinct unknown type names across rows, in first-seen spelling. */
export function unknownTypes(rows: ImportRow[]): string[] {
  const seen = new Map<string, string>()
  for (const r of rows) if (r.unknownType && !seen.has(normalizeTypeKey(r.unknownType))) seen.set(normalizeTypeKey(r.unknownType), r.unknownType)
  return [...seen.values()]
}

/* ------------------------------- the grid -------------------------------- */

export interface GridRow {
  date: string
  type: string
  note: string
  amount: string
  billed: boolean
  issues: string[]
}

export const gridRowBlank = (r: GridRow) => !r.note.trim() && !String(r.amount).trim() && !r.type

/** Only + and − (what a phone keypad can type); anything else is left for validation. */
export function evalSum(text: string): number | null {
  const t = text.replace(/[,\s₹]/g, '')
  if (!/^\d+(\.\d+)?([+-]\d+(\.\d+)?)+$/.test(t)) return null
  let total = 0
  for (const m of t.matchAll(/([+-]?)(\d+(?:\.\d+)?)/g)) total += (m[1] === '-' ? -1 : 1) * parseFloat(m[2])
  return Math.round(total * 100) / 100
}

/** A typed amount: "120+80" is worked out; anything else is passed on as typed. */
export function gridAmount(raw: string): string {
  const text = String(raw ?? '').trim().replace(/[,\s₹]/g, '')
  const sum = evalSum(text)
  return sum !== null ? String(sum) : text
}

export function gridToRaw(rows: GridRow[]): RawRow[] {
  const out: RawRow[] = []
  rows.forEach((r, i) => {
    if (gridRowBlank(r)) return
    out.push({ Date: r.date, Type: r.type, Note: r.note.trim(), Amount: gridAmount(r.amount), Billed: r.billed ? 'Yes' : 'No', gridIndex: i })
  })
  return out
}

export function sampleCsv(trackBilling: boolean): string {
  const header = [...BASE_HEADERS, ...(trackBilling ? [BILLED_HEADER] : [])].join(',')
  const example = ['2026-01-01', 'Food', 'Lunch with team', '500', ...(trackBilling ? ['No'] : [])].join(',')
  return `${header}\n${example}\n`
}
