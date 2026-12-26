import { describe, expect, it } from "vitest"

import { paceOf, placeAt } from "./pace"

const RATE = 24_000

// Speech of a kind: a vowel held for a second, a pause of half a second, and
// a second of short sounds of 50 ms, tones and noise by turns.
function speech() {
  const samples = new Float32Array(2.5 * RATE)
  let state = 1
  for (let i = 0; i < samples.length; i++) {
    state = (state * 48_271) % 2_147_483_647
    const seconds = i / RATE
    if (seconds < 1) {
      samples[i] = 0.5 * Math.sin(2 * Math.PI * 200 * seconds)
    } else if (seconds >= 1.5) {
      samples[i] =
        Math.floor(seconds / 0.05) % 2 === 0
          ? 0.4 * Math.sin(2 * Math.PI * 300 * seconds)
          : 0.2 * (state / 1_073_741_824 - 1)
    }
  }
  return samples
}

describe("paceOf", () => {
  const input = speech()

  it.each([1.25, 2, 4])("fills the time there is at %sx", (speed) => {
    const length = Math.ceil(input.length / speed)
    const { starts, step } = paceOf(input, length, RATE)
    expect(starts.at(-1)).toBeCloseTo(length, 0)
    for (let i = 1; i < starts.length; i++) {
      const taken = starts[i]! - starts[i - 1]!
      expect(taken).toBeGreaterThan(0)
      // Never slower than it was said.
      expect(taken).toBeLessThanOrEqual(step + 1e-6)
    }
  })

  it("gives the most time to what changes and the least to a pause", () => {
    const { starts, step } = paceOf(input, input.length / 4, RATE)
    const share = (from: number, to: number) =>
      (starts[Math.round((to * RATE) / step)]! -
        starts[Math.round((from * RATE) / step)]!) /
      ((to - from) * RATE)
    const vowel = share(0.2, 0.8)
    const pause = share(1.1, 1.4)
    const short = share(1.6, 2.4)
    expect(short).toBeGreaterThan(2 * vowel)
    expect(pause).toBeLessThan(vowel / 2)
  })

  it("keeps silence at an even pace", () => {
    const pace = paceOf(new Float32Array(RATE), RATE / 2, RATE)
    expect(placeAt(pace, RATE / 4)).toBeCloseTo(RATE / 2, 0)
  })

  it("finds the place of what is played, always onwards", () => {
    const pace = paceOf(input, input.length / 3, RATE)
    let last = 0
    for (let at = 0; at <= input.length / 3; at += 200) {
      const place = placeAt(pace, at)
      expect(place).toBeGreaterThanOrEqual(last)
      last = place
    }
    expect(placeAt(pace, 0)).toBe(0)
    expect(placeAt(pace, input.length / 3)).toBeCloseTo(input.length, -1)
  })
})
