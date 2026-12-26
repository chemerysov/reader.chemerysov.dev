import { describe, expect, it } from "vitest"

import { stretch } from "./stretch"

const RATE = 24_000

function tone(hertz: number, seconds: number): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(Math.round(RATE * seconds))
  for (let i = 0; i < samples.length; i++) {
    samples[i] = 0.5 * Math.sin((2 * Math.PI * hertz * i) / RATE)
  }
  return samples
}

// The pitch, from how often the signal crosses zero upwards, away from the
// edges.
function frequency(samples: Float32Array): number {
  const from = Math.floor(samples.length * 0.1)
  const to = Math.floor(samples.length * 0.9)
  let crossings = 0
  for (let i = from + 1; i < to; i++) {
    if (samples[i - 1]! < 0 && samples[i]! >= 0) {
      crossings++
    }
  }
  return (crossings * RATE) / (to - from)
}

describe("stretch", () => {
  it("leaves the audio as it is at normal speed", () => {
    const input = tone(220, 0.5)
    expect(stretch(input, 1, RATE).samples).toBe(input)
  })

  it.each([0.75, 1.5, 2, 3, 4])(
    "plays %sx in the time it should, at the same pitch",
    (speed) => {
      const input = tone(220, 2)
      const { samples: output, placeAt } = stretch(input, speed, RATE)
      expect(output.length).toBe(Math.ceil(input.length / speed))
      expect(placeAt(output.length / RATE)).toBeCloseTo(2, 1)
      expect(frequency(output)).toBeCloseTo(220, -1)
      expect(Math.abs(frequency(output) - 220)).toBeLessThan(5)
    }
  )

  it("keeps a steady tone at a steady level", () => {
    const { samples: output } = stretch(tone(220, 2), 2, RATE)
    let peak = 0
    let trough = Infinity
    // The loudest sample of each 10 ms, away from the edges.
    for (let at = 2400; at + 240 < output.length - 2400; at += 240) {
      let max = 0
      for (let i = at; i < at + 240; i++) {
        max = Math.max(max, Math.abs(output[i]!))
      }
      peak = Math.max(peak, max)
      trough = Math.min(trough, max)
    }
    expect(peak).toBeLessThan(0.55)
    expect(trough).toBeGreaterThan(0.4)
  })

  // Between two frames nothing may be passed over: a click of 5 ms, as short
  // as the burst of a "t", is heard wherever it falls.
  it("keeps every short sound at 4x", () => {
    for (let at = 0.5; at < 0.6; at += 0.007) {
      const input = tone(150, 1.2)
      const from = Math.round(at * RATE)
      for (let i = 0; i < 120; i++) {
        input[from + i]! += i % 6 < 3 ? 0.4 : -0.4
      }
      const { samples } = stretch(input, 4, RATE)
      expect(samples.some((sample) => Math.abs(sample) > 0.6)).toBe(true)
    }
  })

  it("handles audio shorter than a frame", () => {
    const { samples: output } = stretch(tone(220, 0.01), 2, RATE)
    expect(output.length).toBe(120)
    expect(output.every(Number.isFinite)).toBe(true)
  })

  it("stretches ten seconds quickly enough for the page", () => {
    const input = tone(180, 10)
    const started = performance.now()
    stretch(input, 2, RATE)
    expect(performance.now() - started).toBeLessThan(200)
  })
})
