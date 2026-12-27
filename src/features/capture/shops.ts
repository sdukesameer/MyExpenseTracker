/* ---------------------------------------------------------------------------
   Shop names on captured payments

   Banks print a legal or shortened name ("INNOVATIVERETAILCONCEP"), a UPI
   handle ("shop12.metro"), or nothing. This turns that into the name you know:
   first the one you typed yourself, then a few well-known companies, then the
   bank's own text. The stored row keeps the bank's version, because that is
   what the next message from the same shop will say.
   --------------------------------------------------------------------------- */

/** Legal names behind familiar apps, matched at the start with spaces ignored. */
const KNOWN: [RegExp, string][] = [
  [/^innovativeretail/, 'BigBasket'],
  [/^bundltech/, 'Swiggy'],
  [/^kiranakart/, 'Zepto'],
  [/^blinkcommerce/, 'Blinkit'],
  [/^anitechnologies/, 'Ola'],
  [/^roppentransport/, 'Rapido'],
  [/^uber(?:india|rides?|trip|$)/, 'Uber'],
  [/^amazonpaybalanceload/, 'Amazon Pay balance'],
  // A masked UPI handle, "***********iggy@axisb": the four letters left say it.
  [/^upiiggy$/, 'Swiggy'],
]

/** Older captures can carry the text that followed the name, or bits of the
    email's prose: "cc" is from "Email us at cc.disputes@...". */
export function cleanMerchant(raw: string | null | undefined): string {
  const name = String(raw ?? '')
    .replace(/\s*with Reference Number.*$/i, '')
    .replace(/\.\s+To dispute.*$/i, '')
    .trim()
  return name === 'cc' || /^(?:every step|all times\b.*)$/i.test(name) ? '' : name
}

export const shopKey = (merchant: string) => merchant.trim().toLowerCase()

export function shopName(merchant: string, names: Record<string, string> = {}): string {
  const key = shopKey(merchant)
  const own = Object.hasOwn(names, key) ? names[key] : ''
  if (own && typeof own === 'string') return own
  const squashed = merchant.toLowerCase().replace(/[^a-z0-9]/g, '')
  return KNOWN.find(([re]) => re.test(squashed))?.[1] ?? merchant
}

/** Paying off a card: the purchases on it were captured one by one already. */
export const isCardBill = (merchant: string) => /\bcard bill$/i.test(merchant)

export const QUIET_DAYS: Record<string, number> = { sms: 5, email: 7, api: 7 }

/** Forwarders that used to send and have stopped, longest silence first. */
export function quietSources(
  seen: Record<string, { at: string }>,
  snoozed: Record<string, string> = {},
  now = Date.now(),
): { source: string; days: number }[] {
  return Object.keys(QUIET_DAYS)
    .filter((source) => seen[source] && !(Date.parse(snoozed[source] ?? '') > now))
    .map((source) => ({ source, days: Math.floor((now - Date.parse(seen[source].at)) / 86400e3) }))
    .filter(({ source, days }) => days >= QUIET_DAYS[source])
    .sort((a, b) => b.days - a.days)
}
