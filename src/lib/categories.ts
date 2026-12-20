/* A type keeps one colour and one icon everywhere: chips, rows, charts.
   The colour is a stable hash of the name (same hash as 1.x, so a type keeps
   the hue people are used to); the icon is guessed from the name and can be
   overridden in Settings → Categories, stored in settings.typeIcons. */

export const PALETTE = [
  '#6366f1', '#10b981', '#f59e0b', '#ec4899', '#0ea5e9', '#8b5cf6',
  '#f43f5e', '#14b8a6', '#84cc16', '#f97316', '#06b6d4', '#a855f7',
]

export function categoryColor(name: string, overrides?: Record<string, string>): string {
  const custom = overrides?.[name]
  if (custom && /^#[0-9a-f]{6}$/i.test(custom)) return custom
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  return PALETTE[hash % PALETTE.length]
}

const GUESSES: [RegExp, string][] = [
  [/food|meal|lunch|dinner|breakfast|restaurant|swiggy|zomato|eat|snack|dining/i, '🍔'],
  [/grocer|instamart|blinkit|zepto|bigbasket|vegetable|fruit|milk|kirana/i, '🛒'],
  [/coffee|tea|chai|cafe|starbucks/i, '☕'],
  [/drink|bar|beer|alcohol|liquor|pub/i, '🍻'],
  [/transport|travel|uber|ola|cab|taxi|metro|bus|auto|rapido|commute/i, '🚕'],
  [/fuel|petrol|diesel|gas station|ev charg/i, '⛽'],
  [/flight|air|trip|holiday|vacation|hotel|stay/i, '✈️'],
  [/rent|house|home|housing|maintenance|society/i, '🏠'],
  [/util|electric|power|water|bill|wifi|internet|broadband|recharge|mobile|phone/i, '💡'],
  [/entertain|movie|netflix|prime|hotstar|spotify|music|game|ott|subscription/i, '🎬'],
  [/shop|amazon|flipkart|myntra|cloth|apparel|fashion|shoe/i, '🛍️'],
  [/health|medic|doctor|pharma|hospital|clinic|dental|gym|fitness|yoga/i, '💊'],
  [/educat|course|book|school|college|tuition|class|learn/i, '📚'],
  [/gift|donat|charity|temple|church|mosque/i, '🎁'],
  [/emi|loan|credit|insurance|invest|sip|mutual|tax/i, '🏦'],
  [/pet|dog|cat|vet/i, '🐾'],
  [/kid|child|baby|toy/i, '🧸'],
  [/beauty|salon|spa|grooming|personal care|haircut|cosmetic/i, '💅'],
  [/office|work|business|client/i, '💼'],
  [/family|parents|mom|dad/i, '👪'],
  [/repair|service|maintain|plumb|electrician|car|bike|vehicle/i, '🔧'],
  [/party|celebrat|event/i, '🎉'],
  [/other|misc|general/i, '🧾'],
]

export function categoryIcon(name: string, overrides?: Record<string, string>): string {
  const custom = overrides?.[name]
  if (custom) return custom
  for (const [re, icon] of GUESSES) if (re.test(name)) return icon
  return '🏷️'
}

/** A choice of icons for the picker in Settings → Categories. */
export const ICON_CHOICES = [
  '🍔', '🛒', '☕', '🍻', '🍕', '🥗', '🚕', '⛽', '🚇', '✈️', '🏠', '💡', '📱', '🌐', '🎬', '🎮', '🎵', '🛍️', '👕', '👟',
  '💊', '🏋️', '📚', '🎓', '🎁', '🏦', '💳', '📈', '🐾', '🧸', '💅', '💼', '👪', '🔧', '🚗', '🏍️', '🎉', '🧾', '🏷️', '❤️',
]

/** rgba() from a #rrggbb, for soft backgrounds. */
export function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}
