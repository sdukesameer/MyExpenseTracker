import { afterEach, describe, expect, it, vi } from 'vitest'
import { keptRows, mergeRows, parseRupeesField, readReceipt, scanSummary, toPaise, type ScanRow } from './scan'

vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }))

const row = (name: string, qty: number, totalPaise: number, on = true): ScanRow => ({ name, qty, totalPaise, kind: 'item', on })

describe('scan helpers', () => {
  it('summarises kept lines', () => expect(scanSummary([row('Milk Maid', 2, 1), row('Potato', 1, 1)])).toBe('Milk Maid ×2 + Potato ×1'))
  it('collapses the tail to fit', () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(`Item number ${i}`, 1, 100))
    const s = scanSummary(rows, 100)
    expect(s.length).toBeLessThanOrEqual(100)
    expect(s).toMatch(/\+ \d+ more$/)
  })
  it('caps long names', () => expect(scanSummary([row('x'.repeat(60), 1, 1)])).toBe('x'.repeat(39) + '… ×1'))
  it('converts rupees to paise exactly', () => {
    expect(toPaise('100.10')).toBe(10010)
    expect(toPaise('1,200')).toBe(120000)
    expect(toPaise('0')).toBeNull()
    expect(toPaise('1.234')).toBeNull()
    expect(parseRupeesField('₹ 45.678')).toBe(4567)
    expect(parseRupeesField('')).toBe(0)
  })
  it('keeps only ticked, named, priced rows', () => expect(keptRows([row('A', 1, 100), row('', 1, 100), row('B', 1, 0), row('C', 1, 5, false)]).map((r) => r.name)).toEqual(['A']))
  it('merges a second batch without the overlap', () => {
    const m = mergeRows([row('Milk', 1, 3000)], [row('milk', 1, 3000), row('Eggs', 1, 7000)])
    expect(m.added).toBe(1)
    expect(m.rows.map((r) => r.name)).toEqual(['Milk', 'Eggs'])
  })
})

describe('when the server stops the scan mid-read', () => {
  afterEach(() => vi.unstubAllGlobals())
  const answer = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })

  it('asks for text recognition instead of giving up', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(answer(504, '<html>Gateway Timeout</html>')).mockResolvedValueOnce(answer(200, { rows: [{ name: 'Onion', qty: 1, totalPaise: 4200, kind: 'item' }], by: 'OCR.space', ocr: true }))
    vi.stubGlobal('fetch', fetch)
    expect(await readReceipt([])).toMatchObject({ kind: 'rows', ocr: true, rows: [{ name: 'Onion', totalPaise: 4200 }] })
    expect(JSON.parse(fetch.mock.calls[1][1].body).engine).toBe('ocr')
  })
  it('offers another try when that fails too', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(answer(504, '')).mockResolvedValueOnce(answer(503, { error: 'no', fallback: true, tried: [{ label: 'OCR.space' }] })))
    expect(await readReceipt([])).toMatchObject({ kind: 'busy', tried: [{ label: 'OCR.space' }] })
  })
  it('says why when the server refuses the second request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(answer(504, '')).mockResolvedValueOnce(answer(429, { error: 'Too many scans just now' })))
    await expect(readReceipt([])).rejects.toThrow('Too many scans just now')
  })
})
