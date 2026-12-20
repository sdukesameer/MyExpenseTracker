/* ---------------------------------------------------------------------------
   Speaking an expense

   The Web Speech API is free and on-device on iOS. Where it is absent the mic
   is never shown. What is heard goes into a box to be checked, never straight
   into the database: recognition mishears amounts, and ₹4,500 filed instead of
   ₹450 is worse than one more tap.
   --------------------------------------------------------------------------- */

import { MAX_AMOUNT } from '@/lib/config'

const SPOKEN_NUMBERS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
}
const SPOKEN_SCALES: Record<string, number> = { hundred: 100, thousand: 1000, lakh: 100000, lac: 100000, crore: 10000000 }

/** "four fifty rupees swiggy" → 450. null when no number was said. */
export function parseSpokenAmount(text: string): number | null {
  const words = String(text ?? '').toLowerCase().replace(/[^a-z0-9. ]/g, ' ').split(/\s+/).filter(Boolean)
  let total = 0
  let current = 0
  let heard = false
  for (const word of words) {
    if (/^\d+(\.\d{1,2})?$/.test(word)) {
      current += parseFloat(word)
      heard = true
      continue
    }
    if (word in SPOKEN_NUMBERS) {
      const value = SPOKEN_NUMBERS[word]
      // "four fifty" is 450, not 54: a single digit straight before a tens word is a price said aloud.
      if (current >= 1 && current <= 9 && value >= 20 && value % 10 === 0) current = current * 100 + value
      else current += value
      heard = true
      continue
    }
    if (word in SPOKEN_SCALES) {
      const scale = SPOKEN_SCALES[word]
      if (scale === 100) current = (current || 1) * 100
      else {
        total += (current || 1) * scale
        current = 0
      }
      heard = true
      continue
    }
    // A currency word ends the number: "forty rupees dinner for two" is 40.
    if (heard && total + current > 0 && /^(rupees?|rs|only)$/.test(word)) break
  }
  if (!heard) return null
  const rupees = total + current
  if (!(rupees > 0) || rupees > MAX_AMOUNT) return null
  return Math.round(rupees * 100) / 100
}

/** What is left once the amount and its filler words are taken out. */
export function stripSpokenAmount(text: string): string {
  const filler = new RegExp(`\\b(${Object.keys(SPOKEN_NUMBERS).join('|')}|${Object.keys(SPOKEN_SCALES).join('|')}|rupees?|rs|only|for|and|spent|paid|add)\\b`, 'gi')
  return String(text ?? '')
    .replace(/\d+(\.\d{1,2})?/g, ' ')
    .replace(filler, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** "450 swiggy" from an utterance, for the quick-add parser. */
export function spokenToQuickText(said: string): { text: string; amount: number | null } {
  const amount = parseSpokenAmount(said)
  const description = stripSpokenAmount(said)
  return { amount, text: [amount !== null ? String(amount) : '', description].filter(Boolean).join(' ').trim() }
}

/* ------------------------------- the mic --------------------------------- */

interface Recognition {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  continuous: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort?: () => void
}
type RecognitionCtor = new () => Recognition

function ctor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export const voiceAvailable = () => !!ctor()

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access was refused.',
  'service-not-allowed': 'Microphone access was refused.',
  'no-speech': 'Did not hear anything.',
  'audio-capture': 'No microphone available.',
}

/**
 * Listen once. Resolves with the transcript; rejects with a readable message.
 * Returns a `stop` to end early.
 */
export function listenOnce(): { result: Promise<string>; stop: () => void } {
  const Ctor = ctor()
  if (!Ctor) return { result: Promise.reject(new Error('This browser cannot listen')), stop: () => undefined }
  const rec = new Ctor()
  rec.lang = 'en-IN'
  rec.interimResults = false
  rec.maxAlternatives = 1
  rec.continuous = false
  let settled = false
  const result = new Promise<string>((resolve, reject) => {
    rec.onresult = (e) => {
      settled = true
      resolve(e.results?.[0]?.[0]?.transcript ?? '')
    }
    rec.onerror = (e) => {
      if (settled) return
      settled = true
      reject(new Error(ERRORS[e.error] ?? 'Could not listen'))
    }
    rec.onend = () => {
      if (!settled) {
        settled = true
        resolve('')
      }
    }
    try {
      rec.start()
    } catch {
      settled = true
      reject(new Error('Could not start listening'))
    }
  })
  return {
    result,
    stop: () => {
      try {
        rec.stop()
      } catch {
        /* already stopped */
      }
    },
  }
}
