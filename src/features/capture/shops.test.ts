import { describe, expect, it } from 'vitest'
import { cleanMerchant, isCardBill, quietSources, shopName } from './shops'
import { guessCapture, type CapturedRow } from './api'

describe('shop names', () => {
  it('cleans what older captures stored', () => {
    expect(cleanMerchant('CITY METRO RAILWAYwith Reference Number: 4337The')).toBe('CITY METRO RAILWAY')
    expect(cleanMerchant('Crunchyr. To dispute call 18001080')).toBe('Crunchyr')
    expect(cleanMerchant('every step')).toBe('')
    expect(cleanMerchant('all times Warm regards')).toBe('')
    expect(cleanMerchant('SWIGGY')).toBe('SWIGGY')
  })
  it('prefers your own name, then a known company, then the bank text', () => {
    expect(shopName('shop12.metro', { 'shop12.metro': 'Metro' })).toBe('Metro')
    expect(shopName('INNOVATIVERETAILCONCEP')).toBe('BigBasket')
    expect(shopName('INNOVATIVERETAILCONCEP', { innovativeretailconcep: 'BB Now' })).toBe('BB Now')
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
