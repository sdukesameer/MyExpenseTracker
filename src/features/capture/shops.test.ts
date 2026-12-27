import { describe, expect, it } from 'vitest'
import { cleanMerchant, isCardBill, quietSources, shopName } from './shops'
import { guessCapture, guessRide, type CapturedRow } from './api'
import type { Expense } from '@/lib/types'

describe('shop names', () => {
  it('cleans what older captures stored', () => {
    expect(cleanMerchant('CITY METRO RAILWAYwith Reference Number: 4337The')).toBe('CITY METRO RAILWAY')
    expect(cleanMerchant('Crunchyr. To dispute call 18001080')).toBe('Crunchyr')
    expect(cleanMerchant('every step')).toBe('')
    expect(cleanMerchant('all times Warm regards')).toBe('')
    expect(cleanMerchant('cc')).toBe('')
    expect(cleanMerchant('CC')).toBe('CC')
    expect(cleanMerchant('SWIGGY')).toBe('SWIGGY')
  })
  it('prefers your own name, then a known company, then the bank text', () => {
    expect(shopName('shop12.metro', { 'shop12.metro': 'Metro' })).toBe('Metro')
    expect(shopName('INNOVATIVERETAILCONCEP')).toBe('BigBasket')
    expect(shopName('INNOVATIVERETAILCONCEP', { innovativeretailconcep: 'BB Now' })).toBe('BB Now')
    expect(shopName('UPI ••iggy')).toBe('Swiggy')
    expect(shopName('UPI ••iggy', { 'upi ••iggy': 'Piggy Toys' })).toBe('Piggy Toys')
    expect(shopName('UPI ••1666')).toBe('UPI ••1666')
    expect(shopName('CHAI POINT')).toBe('CHAI POINT')
  })
  it('recognises a card bill', () => {
    expect(isCardBill('SBI card bill')).toBe(true)
    expect(isCardBill('Card Bills Shop')).toBe(false)
  })
})

describe('guessing from a renamed shop', () => {
  const row = { id: 1, amount: 50, merchant: 'shop12.metro', raw_text: 'debited towards shop12.metro@sbi' } as CapturedRow
  it('uses a type that matches your name for it', () => {
    expect(guessCapture(row, ['Metro', 'Food'], new Map(), [], { 'shop12.metro': 'Metro' })).toEqual({ note: '', type: 'Metro' })
  })
  it('remembers what was filed under either name', () => {
    const filed = { note: 'Ticket', type: 'Food' }
    expect(guessCapture(row, ['Food'], new Map([['shop12.metro', filed]]), [])).toEqual(filed)
    expect(guessCapture(row, ['Food'], new Map([['metro', filed]]), [], { 'shop12.metro': 'Metro' })).toEqual(filed)
  })
})

describe('quiet forwarders', () => {
  const now = Date.parse('2026-12-22T00:00:00Z')
  const at = (days: number) => ({ at: new Date(now - days * 86400e3).toISOString() })
  it('warns only about one that worked and stopped', () => {
    expect(quietSources({}, {}, now)).toEqual([])
    expect(quietSources({ sms: at(4), email: at(6) }, {}, now)).toEqual([])
    expect(quietSources({ sms: at(5), email: at(1), test: at(90) }, {}, now)).toEqual([{ source: 'sms', days: 5 }])
  })
  it('stays silent while snoozed', () => {
    expect(quietSources({ sms: at(9) }, { sms: '2026-12-25T00:00:00Z' }, now)).toEqual([])
    expect(quietSources({ sms: at(9) }, { sms: '2026-12-21T00:00:00Z' }, now)).toHaveLength(1)
  })
})

describe('rides', () => {
  const types = ['Food', 'Office', 'Transport']
  // Mon 21 Dec 2026; both receipt clocks, 24-hour and am/pm.
  const ride = (over: Partial<CapturedRow> = {}, at = '11:36') =>
    ({ id: 1, amount: 38, txn_date: '2026-12-21', merchant: 'Uber', raw_text: `Trip details\nBike Saver\n6.17 kilometres, 14 minutes\n${at}\nHome\n11:51\nOffice`, created_at: '2026-12-21T23:59:00Z', ...over }) as CapturedRow
  const office = { note: 'Uber', type: 'Office' }
  const transport = { note: '', type: 'Transport' }

  it('the weekday morning ride is Office, the rest Transport', () => {
    expect(guessRide(ride(), types, [])).toEqual(office)
    expect(guessRide(ride({}, '12:50 PM'), types, [])).toEqual(office)
    expect(guessRide(ride({}, '6:10 PM'), types, [])).toEqual(transport)
    expect(guessRide(ride({ txn_date: '2026-12-20' }), types, [])).toEqual(transport)
    expect(guessRide(ride({ merchant: 'Rapido', raw_text: 'Time of Ride\nDec 21st 2026, 1:12 PM' }), types, [])).toEqual(transport)
  })
  it('only one ride a day goes to Office', () => {
    const logged = [{ id: 9, date: '2026-12-21', type: 'Office', note: 'Uber', amount: 63 }] as unknown as Expense[]
    expect(guessRide(ride(), types, logged)).toEqual(transport)
  })
  it('beats what the last ride was filed as', () => {
    expect(guessCapture(ride({}, '6:10 PM'), types, new Map([['uber', office]]), [])).toEqual(transport)
  })
  it('without a receipt, goes by when the alert came', () => {
    expect(guessRide(ride({ merchant: 'Ola', raw_text: 'debited', created_at: '2026-12-21T05:00:00Z' }), types, [])).toEqual({ note: 'Ola', type: 'Office' })
  })
  it('does not guess at a possible top-up, or without the types', () => {
    expect(guessCapture(ride({ merchant: 'UBER INDIA SYSTEMS', raw_text: 'debited' }), types, new Map([['uber', office]]), [])).toEqual({ note: '', type: '' })
    expect(guessRide(ride(), ['Food'], [])).toBeNull()
  })
})
