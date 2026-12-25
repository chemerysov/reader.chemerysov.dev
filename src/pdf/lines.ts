// The lines of a page's words, and the white space that runs down between
// its columns.

import { sorted } from "@/lib/sorted"

import type { Box, Line, Word } from "./types"

/** The value a share of the way up the values in order: half is the median. */
export const ranked = (values: number[], share: number): number => {
  if (values.length === 0) {
    return 0
  }
  const inOrder = sorted(values, (a, b) => a - b)
  return inOrder[Math.floor((inOrder.length - 1) * share)] ?? 0
}

export const median = (values: number[]): number => ranked(values, 0.5)

/**
 * The white between the lines of running text among these rows: the gaps
 * between most of them, not the wide ones that set parts of a page apart.
 */
export const leading = (rows: readonly Line[]): number =>
  Math.max(
    0,
    ranked(
      rows.slice(1).map((row, i) => row.y - (rows[i]!.y + rows[i]!.h)),
      0.25
    )
  )

export function boxOf(boxes: readonly Box[]): Box {
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const box of boxes) {
    left = Math.min(left, box.x)
    top = Math.min(top, box.y)
    right = Math.max(right, box.x + box.w)
    bottom = Math.max(bottom, box.y + box.h)
  }
  return boxes.length === 0
    ? { x: 0, y: 0, w: 0, h: 0 }
    : { x: left, y: top, w: right - left, h: bottom - top }
}

// A mark raised beside a word: a footnote's number, a sign.
const MARK = /^[\d*†‡§¶,\-–]{1,4}$|^[a-z]$/

/**
 * The lines of words that stand side by side, from the top down, each from
 * left to right. A small word raised above its line is marked as such.
 */
export function linesOf(words: readonly Word[]): Line[] {
  const open: { top: number; bottom: number; words: Word[] }[] = []
  for (const word of sorted(words, (a, b) => a.y + a.h / 2 - (b.y + b.h / 2))) {
    // The line it overlaps by half its own height or more.
    let best: (typeof open)[number] | null = null
    let most = 0
    for (let i = open.length - 1; i >= 0 && i >= open.length - 6; i--) {
      const line = open[i]!
      const overlap =
        Math.min(line.bottom, word.y + word.h) - Math.max(line.top, word.y)
      if (overlap > most) {
        most = overlap
        best = line
      }
    }
    if (best !== null && most >= Math.min(word.h, best.bottom - best.top) / 2) {
      best.words.push(word)
      // The line is as tall as its tallest word, not as all of them
      // together: a raised mark must not join it to the line above.
      if (word.h > best.bottom - best.top) {
        best.top = word.y
        best.bottom = word.y + word.h
      }
    } else {
      open.push({ top: word.y, bottom: word.y + word.h, words: [word] })
    }
  }
  return sorted(
    open.map((line): Line => {
      const inOrder = sorted(line.words, (a, b) => a.x - b.x)
      // The size of its words: of two words, the larger, so that a raised
      // figure after the last word of a line is still told as one.
      const sizes = sorted(
        inOrder.map((word) => word.size),
        (a, b) => a - b
      )
      const size = sizes[Math.ceil((sizes.length - 1) / 2)] ?? 0
      const middle = (line.top + line.bottom) / 2
      for (const word of inOrder) {
        if (
          inOrder.length > 1 &&
          // A browser sets its raised figures at five sixths of the size.
          word.size < size * 0.88 &&
          word.y + word.h / 2 < middle - size * 0.1 &&
          MARK.test(word.text)
        ) {
          word.raised = true
        }
      }
      const { x, y, w, h } = boxOf(inOrder)
      return { x, y, w, h, words: inOrder }
    }),
    (a, b) => a.y - b.y
  )
}

export type Interval = [from: number, to: number]

/** The stretches from `left` to `right` that none of the words covers. */
export function freeOf(
  words: readonly Word[],
  left: number,
  right: number
): Interval[] {
  const free: Interval[] = []
  let at = left
  for (const word of sorted(words, (a, b) => a.x - b.x)) {
    if (word.x > at) {
      free.push([at, word.x])
    }
    at = Math.max(at, word.x + word.w)
  }
  if (right > at) {
    free.push([at, right])
  }
  return free
}

export function intersect(
  a: readonly Interval[],
  b: readonly Interval[]
): Interval[] {
  const both: Interval[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    const from = Math.max(a[i]![0], b[j]![0])
    const to = Math.min(a[i]![1], b[j]![1])
    if (to > from) {
      both.push([from, to])
    }
    if (a[i]![1] < b[j]![1]) {
      i++
    } else {
      j++
    }
  }
  return both
}

/**
 * The white space that runs down between columns of the rows: free in every
 * row, wide enough, and with words to both sides of it.
 */
export function guttersOf(
  rows: readonly Line[],
  free: readonly Interval[],
  wide: number
): Interval[] {
  const words = rows.flatMap((row) => row.words)
  return free.filter(
    ([from, to]) =>
      to - from >= wide &&
      words.some((word) => word.x + word.w <= from + 0.5) &&
      words.some((word) => word.x >= to - 0.5)
  )
}
