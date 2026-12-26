// The words of a page from the runs of text PDF.js reads in its file, each
// with where it is on the page.

import type { Marked } from "./tags"
import type { Word } from "./types"

/** A run of text as PDF.js gives it. */
export type TextRun = {
  str: string
  dir: string
  /** Its matrix in the file's own space. */
  transform: number[]
  width: number
  height: number
  fontName: string
  /** The mark the file puts it under, by which its structure names it. */
  mark?: number
}

export type TextStyle = {
  ascent: number
  descent: number
  vertical: boolean
  fontFamily: string
}

/** How wide a text is in a font of a family, in any unit. */
export type Measure = (text: string, family: string) => number

/** Letters all as wide as each other, where nothing can measure them. */
export const evenly: Measure = (text) => text.length

/** `second` applied before `first`, as PDF.js multiplies its matrices. */
function multiply(first: number[], second: number[]): number[] {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = first
  const [g = 1, h = 0, i = 0, j = 1, k = 0, l = 0] = second
  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ]
}

// A run turned further than this is not part of the running text: a stamp
// up the margin, the label of an axis.
const MAX_TURN = 0.09
// Runs closer than this share of their letters' height are one word.
const JOINED = 0.12

type Piece = Marked & {
  /** The baseline, and whether space was written before or after it. */
  baseline: number
  spaceBefore: boolean
  spaceAfter: boolean
}

function piecesOf(
  run: TextRun,
  style: TextStyle | undefined,
  toPage: number[],
  measure: Measure
): Piece[] {
  if (run.str.trim() === "" || run.dir === "ttb" || style?.vertical === true) {
    return []
  }
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = multiply(
    toPage,
    run.transform
  )
  if (Math.abs(Math.atan2(b, a)) > MAX_TURN) {
    return []
  }
  const size = Math.hypot(c, d)
  if (!(size > 0) || !(run.width > 0)) {
    return []
  }
  const ascent =
    style !== undefined && style.ascent > 0.4 && style.ascent < 1.2
      ? style.ascent
      : 0.85
  const descent =
    style !== undefined && style.descent < 0 && style.descent > -0.6
      ? style.descent
      : -0.2
  const family = style?.fontFamily ?? "sans-serif"
  const whole = measure(run.str, family)
  const at = (index: number) =>
    whole > 0
      ? (measure(run.str.slice(0, index), family) / whole) * run.width
      : (index / run.str.length) * run.width
  const pieces: Piece[] = []
  for (const match of run.str.matchAll(/\S+/g)) {
    const from = at(match.index)
    const to = at(match.index + match[0].length)
    pieces.push({
      text: match[0],
      x: e + from,
      y: f - size * ascent,
      w: Math.max(to - from, size * 0.1),
      h: size * (ascent - descent),
      size,
      font: run.fontName,
      ...(run.mark !== undefined && { mark: run.mark }),
      baseline: f,
      spaceBefore: match.index > 0,
      spaceAfter: match.index + match[0].length < run.str.length,
    })
  }
  return pieces
}

// Words are told apart as repeats by the part of the page they are on.
const cell = (word: Word, dx: number, dy: number) =>
  `${word.text}:${Math.round(word.x / 4) + dx}:${Math.round(word.y / 4) + dy}`

/**
 * Whether a word with the same letters stands where this one does, among
 * those seen. The two may be set in fonts of different heights, so their
 * tops need not agree.
 */
function repeats(seen: ReadonlyMap<string, Word[]>, word: Word): boolean {
  for (const dx of [-1, 0, 1]) {
    for (const dy of [-1, 0, 1]) {
      for (const other of seen.get(cell(word, dx, dy)) ?? []) {
        const shared =
          Math.min(other.y + other.h, word.y + word.h) -
          Math.max(other.y, word.y)
        if (
          Math.abs(other.x - word.x) < word.size * 0.15 &&
          Math.abs(other.w - word.w) < word.size * 0.3 &&
          shared > Math.min(other.h, word.h) * 0.6
        ) {
          return true
        }
      }
    }
  }
  return false
}

/**
 * The words of a page, in the order the file has them. `toPage` is the matrix
 * that takes the file's space to the page as it is shown, its top left corner
 * at the origin.
 */
export function wordsOf(
  runs: readonly TextRun[],
  styles: Readonly<Record<string, TextStyle>>,
  toPage: number[],
  measure: Measure = evenly
): Marked[] {
  const words: Marked[] = []
  // A letter drawn twice in the same place, as some files make bold type,
  // is one letter.
  const seen = new Map<string, Word[]>()
  const isRepeat = (word: Word) => repeats(seen, word)
  let last: Piece | null = null
  for (const run of runs) {
    for (const piece of piecesOf(run, styles[run.fontName], toPage, measure)) {
      const gap: number = last === null ? Infinity : piece.x - (last.x + last.w)
      const previous = words.at(-1)
      if (
        last !== null &&
        previous !== undefined &&
        !last.spaceAfter &&
        !piece.spaceBefore &&
        Math.abs(piece.baseline - last.baseline) < last.size * 0.1 &&
        Math.abs(piece.size - last.size) < last.size * 0.15 &&
        gap < last.size * JOINED &&
        gap > -last.size * 0.5
      ) {
        // The rest of the word before it, which the file wrote in two runs.
        const right = Math.max(previous.x + previous.w, piece.x + piece.w)
        const top = Math.min(previous.y, piece.y)
        previous.text += piece.text
        previous.h = Math.max(previous.y + previous.h, piece.y + piece.h) - top
        previous.y = top
        previous.w = right - previous.x
      } else if (!isRepeat(piece)) {
        const word: Marked = {
          text: piece.text,
          x: piece.x,
          y: piece.y,
          w: piece.w,
          h: piece.h,
          size: piece.size,
          ...(piece.font !== undefined && { font: piece.font }),
          ...(piece.mark !== undefined && { mark: piece.mark }),
        }
        words.push(word)
        const key = cell(word, 0, 0)
        seen.set(key, [...(seen.get(key) ?? []), word])
      } else {
        last = null
        continue
      }
      last = piece
    }
  }
  // A word drawn twice, letter by letter, as type with an outline around it
  // is: once is enough.
  const drawn = new Map<string, Word[]>()
  return words.filter((word) => {
    if (repeats(drawn, word)) {
      return false
    }
    const key = cell(word, 0, 0)
    drawn.set(key, [...(drawn.get(key) ?? []), word])
    return true
  })
}
