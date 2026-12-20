// Speech comes back as words at least as often as digits. Every case here is
// something a phone returns for an Indian English speaker saying an amount.
import { describe, expect, it } from 'vitest'
import { parseSpokenAmount, spokenToQuickText, stripSpokenAmount } from './voice'

describe('digits, however they arrive', () => {
  it('plain digits', () => expect(parseSpokenAmount('450 swiggy')).toBe(450))
  it('with a currency word', () => expect(parseSpokenAmount('450 rupees swiggy')).toBe(450))
  it('decimals survive', () => expect(parseSpokenAmount('45.50 chai')).toBe(45.5))
})

describe('spoken words', () => {
  it('"forty"', () => expect(parseSpokenAmount('chai forty rupees')).toBe(40))
  it('"four fifty" is 450, not 54', () => expect(parseSpokenAmount('four fifty swiggy')).toBe(450))
  it('"two thirty" is 230', () => expect(parseSpokenAmount('two thirty auto')).toBe(230))
  it('"fifty four" is still 54', () => expect(parseSpokenAmount('fifty four rupees')).toBe(54))
  it('"twenty five" is still 25', () => expect(parseSpokenAmount('twenty five chai')).toBe(25))
  it('"four hundred fifty" is unaffected', () => expect(parseSpokenAmount('four hundred fifty')).toBe(450))
  it('"two hundred fifty"', () => expect(parseSpokenAmount('two hundred fifty dinner')).toBe(250))
  it('a bare "hundred" is 100', () => expect(parseSpokenAmount('hundred rupees petrol')).toBe(100))
  it('"two thousand"', () => expect(parseSpokenAmount('two thousand rent')).toBe(2000))
  it('"one lakh"', () => expect(parseSpokenAmount('one lakh deposit')).toBe(100000))
  it('"fourty" spelled the common wrong way', () => expect(parseSpokenAmount('fourty rupees')).toBe(40))
})

describe('a currency word ends the number', () => {
  it('"forty rupees dinner for two" is 40', () => expect(parseSpokenAmount('forty rupees dinner for two')).toBe(40))
})

describe('nothing to find', () => {
  it('no number at all', () => expect(parseSpokenAmount('lunch at the office')).toBeNull())
  it('empty', () => expect(parseSpokenAmount('')).toBeNull())
  it('over the cap is refused', () => expect(parseSpokenAmount('nine crore')).toBeNull())
})

describe('what is left is the description', () => {
  it('digits and filler stripped', () => expect(stripSpokenAmount('450 rupees for swiggy')).toBe('swiggy'))
  it('spoken numbers stripped', () => expect(stripSpokenAmount('chai forty rupees')).toBe('chai'))
  it('scale words stripped', () => expect(stripSpokenAmount('two hundred fifty dinner')).toBe('dinner'))
  it('nothing but an amount leaves nothing', () => expect(stripSpokenAmount('four fifty rupees')).toBe(''))
  it('the description is left alone otherwise', () => expect(stripSpokenAmount('300 office lunch with the team')).toBe('office lunch with the team'))
})

describe('the pair, on one utterance', () => {
  const said = 'spent four hundred fifty rupees on swiggy'
  it('amount', () => expect(parseSpokenAmount(said)).toBe(450))
  it('description', () => expect(stripSpokenAmount(said)).toBe('on swiggy'))
  it('becomes quick-add text', () => expect(spokenToQuickText('four fifty swiggy')).toEqual({ amount: 450, text: '450 swiggy' }))
})
