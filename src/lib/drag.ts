/* ---------------------------------------------------------------------------
   Letting go of something dragged

   Where it ends up depends on how fast the finger was going as well as how far
   it went: a quick flick counts, a flick back cancels, and a finger that stops
   before lifting has no speed. Distances are px, speeds px per ms.
   --------------------------------------------------------------------------- */

export function speedometer(at: number, time: number) {
  let speed = 0
  return {
    move(to: number, now: number) {
      if (to === at) return
      speed = (to - at) / Math.max(now - time, 1)
      at = to
      time = now
    },
    /** The speed of the last move, or none if the finger has rested since. */
    speed: (now: number) => (now - time > 50 ? 0 : speed),
  }
}

/** Whether a row pulled sideways to `offset` stays open at `open`, a negative distance. */
export function staysOpen(offset: number, open: number, speed: number): boolean {
  if (Math.abs(speed) > 0.3) return speed < 0
  return offset < open / 2
}

/** Where an element is on screen right now, even halfway through a transition. */
export const shiftOf = (el: Element, axis: 'x' | 'y') => {
  const m = new DOMMatrixReadOnly(getComputedStyle(el).transform)
  return axis === 'x' ? m.m41 : m.m42
}
