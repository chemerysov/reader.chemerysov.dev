// What PP-DocLayoutV4 says of a page, made into its regions in the order
// they are read.

import { sorted } from "@/lib/sorted"

import { KINDS, type Region } from "./types"

/** The model looks at a page as a square of this many pixels a side. */
export const LAYOUT_SIDE = 800
/** How many regions it can tell on one page. */
const QUERIES = 300
// A region it is less sure of than this is left out.
const SURE = 0.4

export type LayoutOutput = {
  /** A row for each query: its kind, how sure, and four corners. */
  boxes: Float32Array
  /** Which query each row is of. */
  queries: BigInt64Array | Int32Array
  /** For each pair of queries, how much the first comes before the second. */
  before: Float32Array
  /** For each pair, how much the second is read right after the first. */
  next: Float32Array
}

type Found = Region & { score: number; query: number }

function overlap(a: Region, b: Region): number {
  const width = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const height = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (width <= 0 || height <= 0) {
    return 0
  }
  const both = width * height
  return both / (a.w * a.h + b.w * b.h - both)
}

/**
 * The order the regions are read in. Each is first placed by how many of the
 * others it comes before; then a region the model is sure follows another
 * directly is moved to follow it, which keeps a column together where the
 * count alone would step across to the next.
 */
export function readingOrder(
  count: number,
  before: (first: number, second: number) => number,
  next: (first: number, second: number) => number
): number[] {
  const wins = Array.from({ length: count }, (_, i) => {
    let won = 0
    for (let j = 0; j < count; j++) {
      if (j !== i && before(i, j) > before(j, i)) {
        won++
      }
    }
    return won
  })
  const order = sorted(
    Array.from({ length: count }, (_, i) => i),
    (a, b) => wins[b]! - wins[a]!
  )
  // The follower the model is surest of for each region, each region
  // following one other at most.
  const follower = new Map<number, number>()
  const followed = new Map<number, number>()
  const links: [from: number, to: number, sure: number][] = []
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count; j++) {
      if (i !== j && next(i, j) > 0) {
        links.push([i, j, next(i, j)])
      }
    }
  }
  links.sort((a, b) => b[2] - a[2])
  const heads = (start: number) => {
    let at = start
    for (let steps = 0; followed.has(at) && steps <= count; steps++) {
      at = followed.get(at)!
    }
    return at
  }
  for (const [from, to] of links) {
    // Not one that would close a ring.
    if (!follower.has(from) && !followed.has(to) && heads(from) !== to) {
      follower.set(from, to)
      followed.set(to, from)
    }
  }
  const placed = new Set<number>()
  const result: number[] = []
  for (const region of order) {
    // A chain is read from its head, where the first of its regions stands.
    let at = heads(region)
    while (!placed.has(at)) {
      placed.add(at)
      result.push(at)
      const then = follower.get(at)
      if (then === undefined) {
        break
      }
      at = then
    }
  }
  return result
}

/** The regions of a page in reading order, in shares of the page's size. */
export function regionsOf(output: LayoutOutput): Region[] {
  const found: Found[] = []
  for (let row = 0; row * 10 < output.boxes.length; row++) {
    const at = row * 10
    const kind = KINDS[Math.round(output.boxes[at]!)]
    const score = output.boxes[at + 1]!
    if (kind === undefined || score < SURE) {
      continue
    }
    const xs = [2, 4, 6, 8].map((i) => output.boxes[at + i]!)
    const ys = [3, 5, 7, 9].map((i) => output.boxes[at + i]!)
    const left = Math.max(0, Math.min(...xs))
    const top = Math.max(0, Math.min(...ys))
    const right = Math.min(LAYOUT_SIDE, Math.max(...xs))
    const bottom = Math.min(LAYOUT_SIDE, Math.max(...ys))
    if (right - left < 2 || bottom - top < 2) {
      continue
    }
    found.push({
      kind,
      score,
      query: Number(output.queries[row] ?? row),
      x: left / LAYOUT_SIDE,
      y: top / LAYOUT_SIDE,
      w: (right - left) / LAYOUT_SIDE,
      h: (bottom - top) / LAYOUT_SIDE,
    })
  }
  // Of two that cover the same part of the page, the surer one stays.
  found.sort((a, b) => b.score - a.score)
  const kept: Found[] = []
  for (const region of found) {
    if (
      !kept.some(
        (other) =>
          overlap(region, other) > (other.kind === region.kind ? 0.6 : 0.9)
      )
    ) {
      kept.push(region)
    }
  }
  const pair = (matrix: Float32Array) => (first: number, second: number) =>
    matrix[kept[first]!.query * QUERIES + kept[second]!.query] ?? 0
  return readingOrder(kept.length, pair(output.before), pair(output.next)).map(
    (index) => {
      const { kind, x, y, w, h } = kept[index]!
      return { kind, x, y, w, h }
    }
  )
}
