import { describe, expect, it } from 'vitest'
import { speedometer, staysOpen } from './drag'

describe('speedometer', () => {
  it('uses the last move, so a flick back reads as going back', () => {
    const s = speedometer(0, 0)
    s.move(100, 100)
    s.move(80, 110)
    expect(s.speed(112)).toBe(-2)
  })
  it('is zero once the finger has rested', () => {
    const s = speedometer(0, 0)
    s.move(50, 10)
    expect(s.speed(11)).toBe(5)
    expect(s.speed(100)).toBe(0)
  })
})

describe('staysOpen', () => {
  it('on a short flick left or a pull past halfway', () => {
    expect(staysOpen(-20, -132, -0.8)).toBe(true)
    expect(staysOpen(-90, -132, 0)).toBe(true)
  })
  it('not on a short pull or a flick right', () => {
    expect(staysOpen(-40, -132, 0)).toBe(false)
    expect(staysOpen(-120, -132, 0.8)).toBe(false)
  })
})
