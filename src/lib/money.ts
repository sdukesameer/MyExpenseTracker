let full: Intl.NumberFormat | null = null
let whole: Intl.NumberFormat | null = null

/** ₹1,23,456.00 — Indian digit grouping. */
export function money(value: unknown): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return '₹0.00'
  full ??= new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return full.format(n)
}

/** ₹1,23,456 — no paise unless there are some. */
export function moneyShort(value: unknown): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return '₹0'
  if (Math.round(n) !== n && Math.abs(n) < 1000) return money(n)
  whole ??= new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
  return whole.format(Math.round(n))
}

/** ₹1.2L, ₹45k — for chart axes and tight spaces. */
export function moneyCompact(value: unknown): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return '₹0'
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)}Cr`
  if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)}L`
  if (abs >= 1e3) return `${sign}₹${trim(abs / 1e3)}k`
  return `${sign}₹${Math.round(abs)}`
}
const trim = (n: number) => (n >= 100 ? Math.round(n).toString() : n.toFixed(1).replace(/\.0$/, ''))

export const round2 = (n: number) => Math.round(n * 100) / 100

export const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0)
