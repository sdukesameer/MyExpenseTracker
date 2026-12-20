/* Export to Excel: the filtered rows, a TOTAL line, and — when the range is a
   single month with a budget — the budget, spent and remaining lines. The
   layout is the 1.x one, so files people already keep line up. */

import { splitISO, todayISO } from '@/lib/dates'
import type { Budget, Expense } from '@/lib/types'

export type Cell = string | number
export type Matrix = Cell[][]

export function exportFilename(o: { from?: string | null; to?: string | null; typeLabel?: string; billing?: string; trackBilling: boolean }, ext = 'xlsx'): string {
  let name = 'expenses'
  if (o.from && o.to) name += o.from === o.to ? `_${o.from}` : `_${o.from}_to_${o.to}`
  else if (o.from) name += `_from_${o.from}`
  else if (o.to) name += `_until_${o.to}`
  if (o.typeLabel) name += `_${o.typeLabel.replace(/[^\w-]+/g, '-')}`
  if (o.trackBilling && o.billing && o.billing !== 'all') name += `_${o.billing}`
  return `${name}.${ext}`
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function buildExportMatrix(
  rows: Expense[],
  o: { trackBilling: boolean; from?: string | null; to?: string | null; budget?: Pick<Budget, 'monthly_billed_budget' | 'monthly_unbilled_budget'> | null },
): Matrix {
  const headers = o.trackBilling ? ['Date', 'Type', 'Note', 'Amount', 'Billed'] : ['Date', 'Type', 'Note', 'Amount']
  const width = headers.length
  const blank = (): Cell[] => new Array(width).fill('')
  // Captions sit in the Note column and figures in Amount (fixed: 2 and 3).
  const label = (caption: string, value: number): Cell[] => {
    const row = blank()
    row[2] = caption
    row[3] = value
    return row
  }
  const body: Matrix = rows.map((e) => {
    const base: Cell[] = [e.date, e.type, e.note ?? '', Number(e.amount)]
    return o.trackBilling ? [...base, e.billed ? 'Yes' : 'No'] : base
  })
  const total = rows.reduce((s, e) => s + Number(e.amount), 0)
  body.push(blank(), label('TOTAL', r2(total)))

  const a = splitISO(o.from), b = splitISO(o.to)
  const singleMonth = a && b && a.year === b.year && a.month === b.month
  const billedBudget = Number(o.budget?.monthly_billed_budget ?? 0)
  const unbilledBudget = Number(o.budget?.monthly_unbilled_budget ?? 0)
  if (singleMonth && (billedBudget > 0 || unbilledBudget > 0)) {
    const billedSpent = rows.filter((e) => e.billed).reduce((s, e) => s + Number(e.amount), 0)
    const unbilledSpent = total - billedSpent
    body.push(blank())
    if (o.trackBilling) {
      if (billedBudget > 0) body.push(label('BILLED BUDGET', billedBudget), label('BILLED SPENT', r2(billedSpent)), label('BILLED REMAINING', r2(billedBudget - billedSpent)), blank())
      if (unbilledBudget > 0) body.push(label('UNBILLED BUDGET', unbilledBudget), label('UNBILLED SPENT', r2(unbilledSpent)), label('UNBILLED REMAINING', r2(unbilledBudget - unbilledSpent)), blank())
    }
    const totalBudget = billedBudget + unbilledBudget
    body.push(label('TOTAL BUDGET', totalBudget), label('TOTAL SPENT', r2(total)), label('TOTAL REMAINING', r2(totalBudget - total)))
  }
  return [headers, ...body]
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Write a matrix as .xlsx. SheetJS is loaded only now, so it never weighs on the first paint. */
export async function writeXlsx(matrix: Matrix, filename: string) {
  const XLSX = await import('xlsx')
  const sheet = XLSX.utils.aoa_to_sheet(matrix)
  sheet['!cols'] = [{ wch: 12 }, { wch: 18 }, { wch: 40 }, { wch: 14 }, { wch: 10 }].slice(0, matrix[0].length)
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, 'Expenses')
  const out = XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
  downloadBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename)
}

export const backupFilename = () => `expense-tracker-backup-${todayISO()}.json`
