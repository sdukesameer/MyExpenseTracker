/* A type keeps one colour and one icon everywhere: chips, rows, charts.
   The colour is a stable hash of the name (same hash as 1.x, so a type keeps
   the hue people are used to); the icon is guessed from the name and can be
   overridden in Settings → Categories, stored in settings.typeIcons as a key of
   ICONS. Before 2.4 people picked an emoji there: those are kept and shown. */

import {
  Baby, Beer, Bike, BookOpen, BriefcaseBusiness, Car, CarTaxiFront, Clapperboard, Coffee, CreditCard, Dumbbell, Fuel, Gamepad2, Gift, Globe, GraduationCap,
  Heart, House, Landmark, Lightbulb, Music, PartyPopper, PawPrint, Pill, Pizza, Plane, ReceiptText, Salad, Scissors, Shirt, ShoppingBag, ShoppingBasket,
  Smartphone, Tag, TrainFront, TrendingUp, Users, Utensils, Wrench, type LucideIcon,
} from 'lucide-react'

export const PALETTE = [
  '#5b7fb8', '#3d9a74', '#c08a2e', '#d0668f', '#3b94b8', '#9a7d9f',
  '#c9585b', '#2f9490', '#7d9440', '#cb7440', '#5a8f9e', '#a5694f',
]

export function categoryColor(name: string, overrides?: Record<string, string>): string {
  const custom = overrides?.[name]
  if (custom && /^#[0-9a-f]{6}$/i.test(custom)) return custom
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  return PALETTE[hash % PALETTE.length]
}

/** One colour each for a whole set: a name whose hash lands on a taken colour moves to the next free one. */
export function categoryColors(names: string[], overrides?: Record<string, string>): (name: string) => string {
  const out = new Map<string, string>()
  const sorted = [...new Set(names)].sort()
  const chosen = (n: string) => !!overrides?.[n]
  for (const n of [...sorted.filter(chosen), ...sorted.filter((n) => !chosen(n))]) {
    let c = categoryColor(n, overrides)
    if (!chosen(n)) {
      const taken = new Set(out.values())
      const at = PALETTE.indexOf(c)
      for (let i = 0; i < PALETTE.length && taken.has(c); i++) c = PALETTE[(at + i) % PALETTE.length]
    }
    out.set(n, c)
  }
  return (n) => out.get(n) ?? categoryColor(n, overrides)
}

/** The icons a category can have, in the order the picker shows them. */
export const ICONS: Record<string, LucideIcon | undefined> = {
  food: Utensils, groceries: ShoppingBasket, coffee: Coffee, drinks: Beer, pizza: Pizza, salad: Salad, taxi: CarTaxiFront, fuel: Fuel, train: TrainFront, flight: Plane,
  home: House, utilities: Lightbulb, phone: Smartphone, internet: Globe, film: Clapperboard, games: Gamepad2, music: Music, shopping: ShoppingBag, clothes: Shirt, medicine: Pill,
  gym: Dumbbell, books: BookOpen, studies: GraduationCap, gift: Gift, bank: Landmark, card: CreditCard, investing: TrendingUp, pets: PawPrint, baby: Baby, grooming: Scissors,
  work: BriefcaseBusiness, family: Users, repairs: Wrench, car: Car, bike: Bike, party: PartyPopper, receipt: ReceiptText, love: Heart, tag: Tag,
}

const GUESSES: [RegExp, string][] = [
  [/food|meal|lunch|dinner|breakfast|restaurant|swiggy|zomato|eat|snack|dining/i, 'food'],
  [/grocer|instamart|blinkit|zepto|bigbasket|vegetable|fruit|milk|kirana/i, 'groceries'],
  [/coffee|tea|chai|cafe|starbucks/i, 'coffee'],
  [/drink|bar|beer|alcohol|liquor|pub/i, 'drinks'],
  [/transport|travel|uber|ola|cab|taxi|metro|bus|auto|rapido|commute/i, 'taxi'],
  [/fuel|petrol|diesel|gas station|ev charg/i, 'fuel'],
  [/flight|air|trip|holiday|vacation|hotel|stay/i, 'flight'],
  [/rent|house|home|housing|maintenance|society/i, 'home'],
  [/util|electric|power|water|bill|wifi|internet|broadband|recharge|mobile|phone/i, 'utilities'],
  [/entertain|movie|netflix|prime|hotstar|spotify|music|game|ott|subscription/i, 'film'],
  [/shop|amazon|flipkart|myntra|cloth|apparel|fashion|shoe/i, 'shopping'],
  [/health|medic|doctor|pharma|hospital|clinic|dental|gym|fitness|yoga/i, 'medicine'],
  [/educat|course|book|school|college|tuition|class|learn/i, 'books'],
  [/gift|donat|charity|temple|church|mosque/i, 'gift'],
  [/emi|loan|credit|insurance|invest|sip|mutual|tax/i, 'bank'],
  [/pet|dog|cat|vet/i, 'pets'],
  [/kid|child|baby|toy/i, 'baby'],
  [/beauty|salon|spa|grooming|personal care|haircut|cosmetic/i, 'grooming'],
  [/office|work|business|client/i, 'work'],
  [/family|parents|mom|dad/i, 'family'],
  [/repair|service|maintain|plumb|electrician|car|bike|vehicle/i, 'repairs'],
  [/party|celebrat|event/i, 'party'],
  [/other|misc|general/i, 'receipt'],
]

/** A key of ICONS, or an emoji the person chose for themselves. */
export function categoryIcon(name: string, overrides?: Record<string, string>): string {
  const custom = overrides?.[name]
  if (custom) return custom
  for (const [re, icon] of GUESSES) if (re.test(name)) return icon
  return 'tag'
}
