// The README's quick-entry table, plus the amount box and the model.
import { describe, expect, it } from 'vitest'
import {
  appendOperator, buildQuickModel, evalArithmetic, guessTypeForNote, inferType, parseAmountToken, parseQuickAdd,
  readAmount, suggestedAmounts, tokenizeNote, typeFromHistory,
} from './parser'

const TYPES = ['Food', 'Travel', 'Swiggy', 'Personal Care', 'Care', 'Groceries']
const history = buildQuickModel([
  { note: 'uber to office', amount: 230, type: 'Travel' },
  { note: 'uber home', amount: 180, type: 'Travel' },
  { note: 'office lunch', amount: 250, type: 'Food' },
  { note: 'office lunch', amount: 250, type: 'Food' },
  { note: 'milk', amount: 60, type: 'Groceries' },
  { note: 'milk', amount: 60, type: 'Groceries' },
  { note: 'milk', amount: 62, type: 'Groceries' },
])
const parse = (t: string) => parseQuickAdd(t, history, TYPES)

describe('word order carries no meaning (README table)', () => {
  it('450 swiggy', () => expect(parse('450 swiggy')).toEqual({ amount: 450, type: 'Swiggy', note: 'Swiggy' }))
  it('swiggy 450', () => expect(parse('swiggy 450')).toEqual({ amount: 450, type: 'Swiggy', note: 'Swiggy' }))
  it('office 450 lunch swiggy — the type is plucked out', () => expect(parse('office 450 lunch swiggy')).toEqual({ amount: 450, type: 'Swiggy', note: 'office lunch' }))
  it('dinner 120+80 — sums work mid-line', () => expect(parse('dinner 120+80')).toMatchObject({ amount: 200, note: 'dinner' }))
  it('45 uber — however you filed the last Ubers', () => expect(parse('45 uber')).toEqual({ amount: 45, type: 'Travel', note: 'uber' }))
  it('300 personal care soap — multi-word types match whole', () => expect(parse('300 personal care soap')).toEqual({ amount: 300, type: 'Personal Care', note: 'soap' }))
  it('450 food travel — the first type wins, the rest is the note', () => expect(parse('450 food travel')).toEqual({ amount: 450, type: 'Food', note: 'travel' }))
})

describe('edge cases', () => {
  it('empty is null', () => expect(parse('   ')).toBeNull())
  it('no amount', () => expect(parse('lunch')).toMatchObject({ amount: null, note: 'lunch' }))
  it('1.2k flight', () => expect(parse('1.2k flight')).toMatchObject({ amount: 1200, note: 'flight' }))
  it('₹1,200 and 450/-', () => {
    expect(parseAmountToken('₹1,200')).toBe(1200)
    expect(parseAmountToken('450/-')).toBe(450)
    expect(parseAmountToken('rs450')).toBe(450)
    expect(parseAmountToken('abc')).toBeNull()
  })
  it('an unknown word guesses no type', () => expect(parse('99 zzzqqq')).toMatchObject({ type: '' }))
  it('never returns a type the account lacks', () => {
    const p = parseQuickAdd('45 uber', history, ['Food'])
    expect(p?.type).toBe('')
  })
})

describe('the amount box', () => {
  it('evaluates sums without eval', () => {
    expect(evalArithmetic('120+80+45')).toBe(245)
    expect(evalArithmetic('2*(10+5)')).toBe(30)
    expect(evalArithmetic('100/3')).toBe(33.33)
    expect(evalArithmetic('450')).toBeNull()
    expect(evalArithmetic('5-10')).toBeNull()
    expect(evalArithmetic('1/0')).toBeNull()
    expect(evalArithmetic('alert(1)+1')).toBeNull()
    expect(evalArithmetic('100−20')).toBe(80)
  })
  it('reads what is typed', () => {
    expect(readAmount(' ₹1,200 ')).toBe(1200)
    expect(readAmount('120+80')).toBe(200)
    expect(Number.isNaN(readAmount(''))).toBe(true)
  })
  it('swaps a trailing operator rather than stacking it', () => {
    expect(appendOperator('120', '+')).toBe('120+')
    expect(appendOperator('120+', '-')).toBe('120-')
    expect(appendOperator('', '+')).toBe('')
  })
})

describe('the model', () => {
  it('tokenizes, dropping stopwords and numbers', () => expect(tokenizeNote('Lunch at the Office 2')).toEqual(['lunch', 'office']))
  it('presets are combos seen twice', () => {
    expect(history.presets.map((p) => `${p.note}|${p.amount}`)).toEqual(['office lunch|250', 'milk|60'])
  })
  it('suggested amounts weight the note above the type', () => {
    expect(suggestedAmounts(history, 'milk', 'Food')[0]).toBe(60)
    expect(suggestedAmounts(history, '', '')).toEqual([])
  })
  it('typeFromHistory and inferType', () => {
    expect(typeFromHistory(history, 'uber')).toBe('Travel')
    expect(inferType(history, 'lunch with team')).toBe('Food')
    expect(inferType(history, 'nothing known')).toBe('')
  })
  it('a known note brings its amount and type', () => {
    expect(guessTypeForNote(history, 'Milk', TYPES)).toEqual({ type: 'Groceries', amount: 60 })
    expect(guessTypeForNote(history, '', TYPES)).toEqual({ type: '', amount: null })
  })
})
