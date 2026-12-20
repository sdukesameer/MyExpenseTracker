import { describe, expect, it } from 'vitest'
import { evalSum, gridAmount, gridToRaw, missingHeaders, parseDDMMYYYY, sampleCsv, unknownTypes, validateImportRow } from './importer'
import { buildExportMatrix, exportFilename } from './export'
import type { Expense } from '@/lib/types'

const TYPES = ['Food', 'Personal Care', 'Travel']

describe('validateImportRow', () => {
  const ok = { Date: '2026-08-05', Type: 'food', Note: ' Lunch ', Amount: '₹1,250.50', Billed: 'Yes' }
  it('accepts an export row and normalises it', () => {
    expect(validateImportRow(ok, TYPES, true)).toMatchObject({ valid: true, type: 'Food', note: 'Lunch', amount: 1250.5, date: '2026-08-05', billed: true })
  })
  it('accepts DD/MM/YYYY, Billed/Unbilled and the old column name', () => {
    expect(validateImportRow({ ...ok, Date: '5/8/2026', Billed: undefined, 'Billed/Unbilled': 'Unbilled' }, TYPES, true)).toMatchObject({ valid: true, date: '2026-08-05', billed: false })
    expect(validateImportRow({ ...ok, Type: 'personal-care' }, TYPES, true).type).toBe('Personal Care')
  })
  it('rejects bad values with reasons', () => {
    const r = validateImportRow({ Date: '31/02/2026', Type: '', Note: '', Amount: '12.345', Billed: 'maybe' }, TYPES, true)
    expect(r.valid).toBe(false)
    expect(r.issues).toEqual(['Missing note', 'Missing type', 'Amount must be a number, with at most two decimal places', 'Invalid date (use YYYY-MM-DD or DD/MM/YYYY)', 'Billed must be Yes/No or Billed/Unbilled'])
    expect(validateImportRow({ ...ok, Amount: '2000000' }, TYPES, true).issues).toEqual(['Amount exceeds ₹10,00,000'])
    expect(validateImportRow({ ...ok, Date: '2026-13-01' }, TYPES, true).valid).toBe(false)
  })
  it('ignores Billed in simple mode', () => {
    expect(validateImportRow({ ...ok, Billed: 'garbage' }, TYPES, false)).toMatchObject({ valid: true, billed: false })
  })
  it('flags unknown types so they can be created', () => {
    const rows = [validateImportRow({ ...ok, Type: 'Pets' }, TYPES, true), validateImportRow({ ...ok, Type: 'pets' }, TYPES, true)]
    expect(rows[0].unknownType).toBe('Pets')
    expect(unknownTypes(rows)).toEqual(['Pets'])
  })
  it('keeps the calendar day of a Date cell', () => {
    expect(validateImportRow({ ...ok, Date: new Date('2026-08-04T19:00:00Z') }, TYPES, true).date).toBe('2026-08-05')
  })
})

describe('helpers', () => {
  it('parses day-first dates strictly', () => {
    expect(parseDDMMYYYY('05-08-2026')).toBe('2026-08-05')
    expect(parseDDMMYYYY('29/02/2025')).toBeNull()
  })
  it('lists missing columns', () => {
    expect(missingHeaders(['Date', ' Note ', 'Amount'], true)).toEqual(['Type', 'Billed'])
    expect(missingHeaders(['Date', 'Type', 'Note', 'Amount'], false)).toEqual([])
  })
  it('works out sums in the grid', () => {
    expect(evalSum('120+80-45')).toBe(155)
    expect(evalSum('120')).toBeNull()
    expect(gridAmount(' 1,200 + 30 ')).toBe('1230')
    expect(gridAmount('abc')).toBe('abc')
    expect(
      gridToRaw([
        { date: '2026-08-01', type: 'Food', note: ' Tea ', amount: '10+10', billed: true, issues: [] },
        { date: '2026-08-01', type: '', note: '', amount: '', billed: false, issues: [] },
      ]),
    ).toEqual([{ Date: '2026-08-01', Type: 'Food', Note: 'Tea', Amount: '20', Billed: 'Yes', gridIndex: 0 }])
    expect(sampleCsv(false)).toBe('Date,Type,Note,Amount\n2026-01-01,Food,Lunch with team,500\n')
  })
})

describe('export', () => {
  const rows: Expense[] = [
    { id: 1, date: '2026-08-05', type: 'Food', note: 'Lunch', amount: 250, billed: true },
    { id: 2, date: '2026-08-02', type: 'Rent', note: 'Rent', amount: 18000, billed: false },
  ]
  it('adds totals and, for one month, the budget lines', () => {
    const m = buildExportMatrix(rows, { trackBilling: true, from: '2026-08-01', to: '2026-08-31', budget: { monthly_billed_budget: 1000, monthly_unbilled_budget: 20000 } })
    expect(m[0]).toEqual(['Date', 'Type', 'Note', 'Amount', 'Billed'])
    expect(m[1]).toEqual(['2026-08-05', 'Food', 'Lunch', 250, 'Yes'])
    expect(m.find((r) => r[2] === 'TOTAL')![3]).toBe(18250)
    expect(m.find((r) => r[2] === 'BILLED REMAINING')![3]).toBe(750)
    expect(m.find((r) => r[2] === 'TOTAL REMAINING')![3]).toBe(2750)
  })
  it('leaves budget lines off for multi-month ranges and drops Billed in simple mode', () => {
    const m = buildExportMatrix(rows, { trackBilling: false, from: '2026-07-01', to: '2026-08-31', budget: { monthly_billed_budget: 1, monthly_unbilled_budget: 1 } })
    expect(m[0]).toEqual(['Date', 'Type', 'Note', 'Amount'])
    expect(m.some((r) => r[2] === 'TOTAL BUDGET')).toBe(false)
  })
  it('names the file after the filter', () => {
    expect(exportFilename({ from: '2026-08-01', to: '2026-08-31', typeLabel: 'Food & Drink', billing: 'billed', trackBilling: true })).toBe('expenses_2026-08-01_to_2026-08-31_Food-Drink_billed.xlsx')
    expect(exportFilename({ trackBilling: false })).toBe('expenses.xlsx')
  })
})
