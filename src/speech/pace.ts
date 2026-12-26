// Shares out the time of speech that is sped up. At an even pace the short
// sounds, consonants above all, are gone first, while a long vowel says no
// more for being heard whole. So each moment gets time by how fast the sound
// is changing there, and pauses get the least; the whole still takes exactly
// the time the speed gives it. After Mach1 (Covell, Withgott and Slaney,
// 1998), whose listeners understood such speech better at 2.5 to 4 times its
// pace. Measured on Reader's voices with speech recognisers, together with
// the shorter frames of `./stretch.ts`: at 4x, 5% of the letters are lost in
// place of 35%.

const STEP_SECONDS = 0.005
// The sound is looked at through a window of at least this length.
const WINDOW_SECONDS = 0.02
// The edges of the bands it is looked at in, in hertz, about as wide each as
// the ear tells apart.
const EDGES = [
  100, 200, 300, 400, 510, 630, 770, 920, 1080, 1270, 1480, 1720, 2000, 2320,
  2700, 3150, 3700, 4400, 5300, 6400, 7700, 9500,
]
const BANDS = EDGES.length - 1
// A change is measured between this many steps before and after.
const APART = 2
// What a moment gets however little changes there, of an even share, and the
// most a change can count for, of the average change.
const EVEN = 0.35
const MOST = 3
// Loudness, in decibels below the loud parts of the speech: what is speech,
// and what is silence.
const SPEECH = -35
const SILENCE = -38
// A silence of this many steps is a pause, and shorter ones belong to a
// sound, as before a "t"; its ends are left to the sounds beside it.
const PAUSE_STEPS = 12
const PAUSE_ENDS = 4
const PAUSE = 0.4

/** When each step of the speech is played, counted in samples of both. */
export type Pace = {
  /** How long a step is in the speech. */
  step: number
  /** Where each step starts in what is played, and where the last ends. */
  starts: Float64Array
}

/** The pace of speech played in `length` samples, fewer than it has. */
export function paceOf(
  input: Float32Array,
  length: number,
  sampleRate: number
): Pace {
  const step = Math.round(sampleRate * STEP_SECONDS)
  const steps = Math.ceil(input.length / step)
  const shares = sharesOf(input, step, steps, sampleRate)
  // The factor at which the shares fill the time there is, none taking longer
  // than in the speech itself.
  const target = length / step
  let low = 0
  let high = 1
  const filled = (factor: number) =>
    shares.reduce((sum, share) => sum + Math.min(1, factor * share), 0)
  while (filled(high) < target && high < 1e6) {
    high *= 2
  }
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2
    if (filled(middle) < target) {
      low = middle
    } else {
      high = middle
    }
  }
  const starts = new Float64Array(steps + 1)
  for (let i = 0; i < steps; i++) {
    starts[i + 1] = starts[i]! + Math.min(1, high * shares[i]!) * step
  }
  return { step, starts }
}

/** The place in the speech of a place in what is played, both in samples. */
export function placeAt({ step, starts }: Pace, at: number): number {
  let low = 0
  let high = starts.length - 1
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (starts[middle]! <= at) {
      low = middle
    } else {
      high = middle
    }
  }
  const span = (starts[high] ?? 0) - (starts[low] ?? 0)
  const within = span > 0 ? (at - starts[low]!) / span : 0
  return (low + Math.min(1, Math.max(0, within))) * step
}

function sharesOf(
  input: Float32Array,
  step: number,
  steps: number,
  sampleRate: number
): Float64Array {
  const { bands, energy } = spectrum(input, step, steps, sampleRate)
  const ordered = energy.slice()
  ordered.sort()
  const loud = ordered[Math.floor(steps * 0.95)] ?? 0
  if (loud <= 0) {
    return new Float64Array(steps).fill(1)
  }
  const level = energy.map((each) => 10 * Math.log10(each / loud + 1e-12))

  // Of a band this quiet, no change is counted.
  const floor = (loud * 3e-4) / BANDS
  const changes = new Float64Array(steps)
  for (let i = 0; i < steps; i++) {
    const before = Math.max(0, i - APART) * BANDS
    const after = Math.min(steps - 1, i + APART) * BANDS
    let sum = 0
    for (let band = 0; band < BANDS; band++) {
      sum += Math.abs(
        Math.log(
          (bands[after + band]! + floor) / (bands[before + band]! + floor)
        )
      )
    }
    changes[i] = sum / BANDS
  }
  const change = smooth(changes, 2)
  let total = 0
  let spoken = 0
  for (let i = 0; i < steps; i++) {
    if (level[i]! > SPEECH) {
      total += change[i]!
      spoken++
    }
  }
  const average = total / spoken || 1
  const shares = smooth(
    change.map((each) => EVEN + (1 - EVEN) * Math.min(MOST, each / average)),
    5
  )

  for (let from = 0; from < steps; from++) {
    let to = from
    while (to < steps && level[to]! < SILENCE) {
      to++
    }
    if (to - from >= PAUSE_STEPS) {
      for (let i = from + PAUSE_ENDS; i < to - PAUSE_ENDS; i++) {
        shares[i]! *= PAUSE
      }
    }
    from = to
  }
  return shares
}

/** Each value averaged with those around it, the nearest counting most. */
function smooth(values: Float64Array, reach: number): Float64Array {
  return values.map((_, i) => {
    let sum = 0
    let weights = 0
    for (let j = -reach; j <= reach; j++) {
      const value = values[i + j]
      if (value !== undefined) {
        const weight = reach + 1 - Math.abs(j)
        sum += weight * value
        weights += weight
      }
    }
    return sum / weights
  })
}

/** The energy in each band around the middle of every step, and in all. */
function spectrum(
  input: Float32Array,
  step: number,
  steps: number,
  sampleRate: number
) {
  let size = 1
  while (size < sampleRate * WINDOW_SECONDS) {
    size *= 2
  }
  const edges = EDGES.map((hertz) => Math.round((hertz * size) / sampleRate))
  const window = Float64Array.from(
    { length: size },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / size)
  )
  const transform = fourier(size)
  const real = new Float64Array(size)
  const imaginary = new Float64Array(size)
  const bands = new Float64Array(steps * BANDS)
  const energy = new Float64Array(steps)
  const take = (i: number, into: Float64Array) => {
    const from = i * step + (step >> 1) - size / 2
    let last = input[from - 1] ?? 0
    for (let j = 0; j < size; j++) {
      const sample = input[from + j] ?? 0
      // The high sounds, which are weaker, are raised.
      into[j] = (sample - 0.95 * last) * window[j]!
      last = sample
    }
  }
  // Two steps at a time, one as the real and one as the imaginary numbers of
  // a single transform, which come apart by its symmetry.
  for (let i = 0; i < steps; i += 2) {
    take(i, real)
    take(i + 1, imaginary)
    transform(real, imaginary)
    for (let band = 0; band < BANDS; band++) {
      let one = 0
      let other = 0
      for (let j = edges[band]!; j < edges[band + 1]!; j++) {
        const a = real[j]!
        const b = imaginary[j]!
        const c = real[size - j]!
        const d = imaginary[size - j]!
        one += (a + c) * (a + c) + (b - d) * (b - d)
        other += (b + d) * (b + d) + (c - a) * (c - a)
      }
      bands[i * BANDS + band] = one / 4
      energy[i]! += one / 4
      if (i + 1 < steps) {
        bands[(i + 1) * BANDS + band] = other / 4
        energy[i + 1]! += other / 4
      }
    }
  }
  return { bands, energy }
}

/** A Fourier transform in place, of `size` numbers, a power of two. */
function fourier(size: number) {
  const cosines = new Float64Array(size / 2)
  const sines = new Float64Array(size / 2)
  for (let i = 0; i < size / 2; i++) {
    cosines[i] = Math.cos((2 * Math.PI * i) / size)
    sines[i] = -Math.sin((2 * Math.PI * i) / size)
  }
  return (real: Float64Array, imaginary: Float64Array) => {
    for (let i = 1, j = 0; i < size; i++) {
      let bit = size >> 1
      for (; (j & bit) !== 0; bit >>= 1) {
        j ^= bit
      }
      j ^= bit
      if (i < j) {
        const swapped = real[i]!
        real[i] = real[j]!
        real[j] = swapped
        const other = imaginary[i]!
        imaginary[i] = imaginary[j]!
        imaginary[j] = other
      }
    }
    for (let length = 2; length <= size; length *= 2) {
      const half = length / 2
      const turn = size / length
      for (let start = 0; start < size; start += length) {
        for (let i = 0; i < half; i++) {
          const a = start + i
          const b = a + half
          const cosine = cosines[i * turn]!
          const sine = sines[i * turn]!
          const x = real[b]! * cosine - imaginary[b]! * sine
          const y = real[b]! * sine + imaginary[b]! * cosine
          real[b] = real[a]! - x
          imaginary[b] = imaginary[a]! - y
          real[a]! += x
          imaginary[a]! += y
        }
      }
    }
  }
}
