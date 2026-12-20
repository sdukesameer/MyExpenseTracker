/* ---------------------------------------------------------------------------
   Quick add — the model and the parser behind every way of typing an expense

   Built from the person's own recent rows (no server, no model download):
     · presets      (note, amount, type) combinations repeated at least twice
     · tokenTypes   note word → type → count, for typeFromHistory and inferType
     · amounts      what was actually spent per type and per note word,
                    for the chips under the Amount field
     · noteIndex    distinct past notes, most recent amount/type, for the
                    Note field's suggestions

   parseQuickAdd() turns "450 lunch swiggy" into fields. Word order carries no
   meaning: the amount is the first token that reads as a number or a sum, the
   type is the run of words naming one of your types, and the rest is the note.
   --------------------------------------------------------------------------- */

import { MAX_AMOUNT } from '@/lib/config'

export interface HistoryRow {
  note?: string | null
  amount: number
  type: string
  billed?: boolean
}

export interface Preset {
  note: string
  amount: number
  type: string
  billed: boolean
  count: number
}

export interface NoteEntry {
  note: string
  type: string
  amount: number
  count: number
}

export interface QuickModel {
  presets: Preset[]
  tokenTypes: Record<string, Record<string, number>>
  typeCounts: Record<string, number>
  typeAmounts: Record<string, Record<string, number>>
  tokenAmounts: Record<string, Record<string, number>>
  noteIndex: Map<string, NoteEntry>
  totalNotes: number
}

export const EMPTY_MODEL: QuickModel = {
  presets: [],
  tokenTypes: {},
  typeCounts: {},
  typeAmounts: {},
  tokenAmounts: {},
  noteIndex: new Map(),
  totalNotes: 0,
}

const STOPWORDS = new Set(['for', 'the', 'a', 'an', 'of', 'at', 'on', 'in', 'to', 'and', 'with', 'my', 'from', 'via', 'per', 'by'])

export function tokenizeNote(note: string | null | undefined): string[] {
  return String(note ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t) && !/^\d+$/.test(t))
}

/** '450' | '₹450' | '1.2k' | '1,200' | '450/-' | 'rs450' → number, else null. */
export function parseAmountToken(token: string): number | null {
  const cleaned = String(token).replace(/[₹,]/g, '').replace(/\/-$/, '').replace(/^rs\.?/i, '')
  const m = /^(\d+(?:\.\d+)?)(k)?$/i.exec(cleaned)
  if (!m) return null
  const value = parseFloat(m[1]) * (m[2] ? 1000 : 1)
  return Number.isFinite(value) && value > 0 ? value : null
}

/**
 * A small arithmetic expression, by recursive descent over a whitelisted
 * character set — never eval(). Needs at least one operator; null otherwise.
 */
export function evalArithmetic(expression: string): number | null {
  const text = String(expression).replace(/\s+/g, '').replace(/−/g, '-').replace(/×/g, '*')
  if (!text || !/^[0-9+\-*/().]+$/.test(text) || !/[+\-*/]/.test(text)) return null
  let pos = 0
  const peek = () => text.charAt(pos)
  const unit = (): number => {
    if (peek() === '(') {
      pos++
      const v = sum()
      if (peek() !== ')') throw new Error('unbalanced')
      pos++
      return v
    }
    if (peek() === '-') {
      pos++
      return -unit()
    }
    if (peek() === '+') {
      pos++
      return unit()
    }
    const m = /^\d+(?:\.\d+)?/.exec(text.slice(pos))
    if (!m) throw new Error('expected number')
    pos += m[0].length
    return parseFloat(m[0])
  }
  const product = (): number => {
    let v = unit()
    while (peek() === '*' || peek() === '/') {
      const op = text.charAt(pos++)
      const r = unit()
      if (op === '/' && r === 0) throw new Error('divide by zero')
      v = op === '*' ? v * r : v / r
    }
    return v
  }
  const sum = (): number => {
    let v = product()
    while (peek() === '+' || peek() === '-') {
      const op = text.charAt(pos++)
      const r = product()
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  try {
    const v = sum()
    if (pos !== text.length || !Number.isFinite(v) || v < 0) return null
    return Math.round(v * 100) / 100
  } catch {
    return null
  }
}

/** The amount box, tolerating "₹1,200", " 450 " and unresolved maths. NaN when empty. */
export function readAmount(raw: string): number {
  const text = String(raw ?? '').trim()
  if (!text) return NaN
  const computed = evalArithmetic(text)
  if (computed !== null) return computed
  return parseFloat(text.replace(/[₹,\s]/g, ''))
}

/** Append + or −, swapping a trailing operator rather than stacking it. */
export function appendOperator(value: string, op: '+' | '-'): string {
  const v = String(value ?? '').trim()
  if (!v) return v
  return /[+\-*/]$/.test(v) ? v.slice(0, -1) + op : v + op
}

export function buildQuickModel(rows: HistoryRow[]): QuickModel {
  const combos = new Map<string, Preset>()
  const tokenTypes: QuickModel['tokenTypes'] = {}
  const typeCounts: QuickModel['typeCounts'] = {}
  const typeAmounts: QuickModel['typeAmounts'] = {}
  const tokenAmounts: QuickModel['tokenAmounts'] = {}
  const noteIndex = new Map<string, NoteEntry>()
  let totalNotes = 0
  const tally = (bucket: Record<string, Record<string, number>>, key: string, amount: number) => {
    if (!Number.isFinite(amount) || amount <= 0) return
    bucket[key] ??= {}
    bucket[key][amount] = (bucket[key][amount] ?? 0) + 1
  }
  for (const row of rows) {
    const note = String(row.note ?? '').trim()
    const type = row.type
    const amount = Number(row.amount)
    if (!type) continue
    typeCounts[type] = (typeCounts[type] ?? 0) + 1
    totalNotes++
    tally(typeAmounts, type, amount)
    for (const token of tokenizeNote(note)) {
      tokenTypes[token] ??= {}
      tokenTypes[token][type] = (tokenTypes[token][type] ?? 0) + 1
      tally(tokenAmounts, token, amount)
    }
    if (note) {
      // Rows arrive newest first: the first sighting is the amount worth offering back.
      const seen = noteIndex.get(note.toLowerCase())
      if (seen) seen.count++
      else noteIndex.set(note.toLowerCase(), { note, type, amount, count: 1 })
    }
    if (!note || !Number.isFinite(amount) || amount <= 0) continue
    const key = `${note.toLowerCase()}|${amount}|${type}`
    const entry = combos.get(key) ?? { note, amount, type, billed: !!row.billed, count: 0 }
    entry.count++
    combos.set(key, entry)
  }
  const presets = [...combos.values()]
    .filter((e) => e.count >= 2)
    .sort((a, b) => b.count - a.count || b.amount - a.amount)
    .slice(0, 8)
  return { presets, tokenTypes, typeCounts, typeAmounts, tokenAmounts, noteIndex, totalNotes }
}

/** What has actually been spent on this note/type, note words weighted 3×. */
export function suggestedAmounts(model: QuickModel, note: string, type: string, limit = 4): number[] {
  const score: Record<string, number> = {}
  const add = (bucket: Record<string, number> | undefined, weight: number) => {
    if (!bucket) return
    for (const a of Object.keys(bucket)) score[a] = (score[a] ?? 0) + bucket[a] * weight
  }
  for (const t of tokenizeNote(note)) add(model.tokenAmounts[t], 3)
  add(model.typeAmounts[type], 1)
  return Object.keys(score)
    .map(Number)
    .filter((a) => a > 0 && a <= MAX_AMOUNT)
    .sort((a, b) => score[b] - score[a] || b - a)
    .slice(0, limit)
}

export function mostUsedType(model: QuickModel): string {
  const types = Object.keys(model.typeCounts)
  if (!types.length) return ''
  return types.reduce((best, t) => (model.typeCounts[t] > model.typeCounts[best] ? t : best), types[0])
}

/** The type of the expenses whose notes contain these words — evidence, not a guess. */
export function typeFromHistory(model: QuickModel, note: string): string {
  const counts: Record<string, number> = {}
  for (const token of tokenizeNote(note)) {
    const seen = model.tokenTypes[token]
    if (!seen) continue
    for (const t of Object.keys(seen)) counts[t] = (counts[t] ?? 0) + seen[t]
  }
  const found = Object.keys(counts)
  if (!found.length) return ''
  return found.reduce((best, t) => (counts[t] > counts[best] ? t : best), found[0])
}

/** Naive Bayes over the person's own vocabulary. '' when no word is recognised. */
export function inferType(model: QuickModel, note: string): string {
  const types = Object.keys(model.typeCounts)
  if (!types.length) return ''
  const total = model.totalNotes || 1
  const scores: Record<string, number> = {}
  for (const t of types) scores[t] = Math.log((model.typeCounts[t] || 0.5) / total) * 0.4
  let matched = false
  for (const token of tokenizeNote(note)) {
    const row = model.tokenTypes[token]
    if (!row) continue
    matched = true
    const seen = Object.values(row).reduce((a, b) => a + b, 0)
    for (const t of types) scores[t] += Math.log(((row[t] ?? 0) + 0.15) / (seen + 0.15 * types.length))
  }
  if (!matched) return ''
  return types.reduce((best, t) => (scores[t] > scores[best] ? t : best), types[0])
}

const MAX_TYPE_WORDS = 4

/** The run of words naming one of `typeNames`: longest first, then leftmost. */
export function matchTypeSpan(words: string[], typeNames: string[]): { name: string; at: number; span: number } | null {
  if (!words.length) return null
  const byName: Record<string, string> = {}
  for (const n of typeNames) if (n) byName[n.trim().toLowerCase()] = n
  for (let span = Math.min(words.length, MAX_TYPE_WORDS); span >= 1; span--) {
    for (let at = 0; at + span <= words.length; at++) {
      const phrase = words.slice(at, at + span).join(' ').toLowerCase()
      if (byName[phrase]) return { name: byName[phrase], at, span }
    }
  }
  return null
}

export interface QuickParse {
  amount: number | null
  note: string
  type: string
}

export function parseQuickAdd(text: string, model: QuickModel, typeNames: string[]): QuickParse | null {
  const raw = String(text ?? '').trim()
  if (!raw) return null
  const tokens = raw.split(/\s+/)
  let amount: number | null = null
  let at = -1
  for (let i = 0; i < tokens.length; i++) {
    const v = parseAmountToken(tokens[i])
    if (v !== null) {
      amount = v
      at = i
      break
    }
  }
  if (amount === null) {
    for (let i = 0; i < tokens.length; i++) {
      const v = evalArithmetic(tokens[i])
      if (v !== null && v > 0) {
        amount = v
        at = i
        break
      }
    }
  }
  const rest = tokens.filter((_, i) => i !== at)
  let type = ''
  let noteWords = rest
  const found = matchTypeSpan(rest, typeNames)
  if (found) {
    type = found.name
    noteWords = [...rest.slice(0, found.at), ...rest.slice(found.at + found.span)]
  }
  let note = noteWords.join(' ').trim()
  if (!note && type) note = type
  if (!type && note) type = typeFromHistory(model, note) || inferType(model, note)
  // Only a type the account actually has.
  if (type && !typeNames.includes(type)) type = ''
  return { amount, note, type }
}

/**
 * The type for what is in Note: that exact note before, then a word from
 * history, then the smoothed guess, then the most-used type.
 */
export function guessTypeForNote(model: QuickModel, note: string, typeNames: string[]): { type: string; amount: number | null } {
  const clean = note.trim()
  if (!clean) return { type: '', amount: null }
  const known = model.noteIndex.get(clean.toLowerCase())
  const guess = known?.type || typeFromHistory(model, clean) || inferType(model, clean) || mostUsedType(model)
  return { type: typeNames.includes(guess) ? guess : '', amount: known ? known.amount : null }
}
