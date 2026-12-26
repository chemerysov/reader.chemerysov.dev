// Speeds speech up or slows it down without changing its pitch, in the time
// domain (WSOLA): the audio is cut into overlapping frames, each taken from
// about where the pace puts it, shifted to the offset where it best continues
// the frame before, and laid down at an even spacing.

import { paceOf, placeAt } from "./pace"

// A frame is ffmpeg atempo's up to 1.5x, 1024 samples at 24 kHz. Above that
// it shortens with the speed, since what falls between two frames is never
// heard: frames of that length would skip half the speech at 4x. Any shorter,
// a voice turns rough.
const LONGEST_SECONDS = 1024 / 24_000
const SHORTEST_SECONDS = 0.024
const FRAME_SECONDS = 0.064
const TOLERANCE_SECONDS = 0.008
// The coarse search compares every third sample at every third offset, then
// the best offset is refined sample by sample.
const COARSE = 3

export type Stretched = {
  samples: Float32Array<ArrayBuffer>
  /** Where in the speech a place in the samples is, both in seconds. */
  placeAt: (seconds: number) => number
}

/** The samples played at `speed` times their pace, pitch unchanged. */
export function stretch(
  input: Float32Array<ArrayBuffer>,
  speed: number,
  sampleRate: number
): Stretched {
  if (speed === 1 || input.length === 0) {
    return { samples: input, placeAt: (seconds) => seconds * speed }
  }
  const length = Math.ceil(input.length / speed)
  // Slowed down, everything is there to be heard, so the pace is even.
  const pace = speed > 1 ? paceOf(input, length, sampleRate) : null
  const place = (at: number) => (pace === null ? at * speed : placeAt(pace, at))

  const hop = Math.round(
    (sampleRate *
      Math.min(
        LONGEST_SECONDS,
        Math.max(SHORTEST_SECONDS, FRAME_SECONDS / speed)
      )) /
      2
  )
  const frame = 2 * hop
  const tolerance = Math.round(sampleRate * TOLERANCE_SECONDS)
  const window = Float32Array.from(
    { length: frame },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / frame)
  )
  // Silence on both sides, so that no frame reaches past the ends.
  const margin = 2 * (frame + tolerance)
  const padded = new Float32Array(input.length + 2 * margin)
  padded.set(input, margin)
  const output = new Float32Array(length + 2 * frame)

  // The first frame starts half its length early, so that every sample lies
  // under two, whose windows add up to one.
  let previous: number | null = null
  for (let at = 0; at < length + hop; at += hop) {
    const nominal = margin + Math.round(place(Math.min(at, length))) - hop
    const position: number =
      previous === null
        ? nominal
        : bestOffset(padded, previous + hop, nominal, tolerance, hop)
    for (let i = 0; i < frame; i++) {
      output[at + i]! += padded[position + i]! * window[i]!
    }
    previous = position
  }
  return {
    samples: output.slice(hop, hop + length),
    placeAt: (seconds) => place(seconds * sampleRate) / sampleRate,
  }
}

/**
 * The start near `nominal` from which the audio best continues what follows
 * the previous frame, at `target`, over the `span` the two frames share.
 */
function bestOffset(
  input: Float32Array,
  target: number,
  nominal: number,
  tolerance: number,
  span: number
): number {
  let best = nominal
  let bestScore = -Infinity
  // Of two that fit as well, the nearer to the pace.
  const look = (position: number, step: number) => {
    const score =
      similarity(input, target, position, span, step) -
      (0.05 * Math.abs(position - nominal)) / tolerance
    if (score > bestScore) {
      best = position
      bestScore = score
    }
  }
  for (let p = nominal - tolerance; p <= nominal + tolerance; p += COARSE) {
    look(p, COARSE)
  }
  const coarse = best
  bestScore = -Infinity
  for (let p = coarse - COARSE + 1; p < coarse + COARSE; p++) {
    look(p, 1)
  }
  return best
}

// Cross-correlation, normalised by the energy of both, so that loud passages
// are not preferred for being loud.
function similarity(
  input: Float32Array,
  a: number,
  b: number,
  span: number,
  step: number
): number {
  let product = 0
  let energyA = 0
  let energyB = 0
  for (let i = 0; i < span; i += step) {
    const x = input[a + i]!
    const y = input[b + i]!
    product += x * y
    energyA += x * x
    energyB += y * y
  }
  const energy = energyA * energyB
  return energy > 0 ? product / Math.sqrt(energy) : 0
}
