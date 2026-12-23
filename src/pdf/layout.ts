// The blocks of a page, in the order they are read, from its words: by the
// regions the layout model found, or else by geometry alone, which tells
// columns from the white space that runs down between them.

import { sorted } from "@/lib/sorted"

import type { Block, Box, Kind, Line, Region, Word } from "./types"

/** The value a share of the way up the values in order: half is the median. */
const ranked = (values: number[], share: number): number => {
  if (values.length === 0) {
    return 0
  }
  const inOrder = sorted(values, (a, b) => a - b)
  return inOrder[Math.floor((inOrder.length - 1) * share)] ?? 0
}

const median = (values: number[]): number => ranked(values, 0.5)

/**
 * The white between the lines of running text among these rows: the gaps
 * between most of them, not the wide ones that set parts of a page apart.
 */
const leading = (rows: readonly Line[]): number =>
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
      const size = median(inOrder.map((word) => word.size))
      const middle = (line.top + line.bottom) / 2
      for (const word of inOrder) {
        if (
          inOrder.length > 1 &&
          word.size < size * 0.8 &&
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

type Interval = [from: number, to: number]

/** The stretches from `left` to `right` that none of the words covers. */
function freeOf(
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

function intersect(a: readonly Interval[], b: readonly Interval[]): Interval[] {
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
function guttersOf(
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

type Leaf = { rows: Line[]; table: boolean }

/**
 * Cuts words into the stretches read one after another: a stretch of rows
 * with white space running down between its columns is read column by
 * column, each cut the same way in turn.
 */
function flow(words: readonly Word[], em: number, depth = 0): Leaf[] {
  const rows = linesOf(words)
  if (rows.length === 0) {
    return []
  }
  const extent = boxOf(rows)
  const left = extent.x
  const right = extent.x + extent.w
  const wide = em * 1.1
  const frees = rows.map((row) => freeOf(row.words, left, right))
  // White deeper than this between two rows sets parts of the page apart.
  const apart = Math.max(em * 2, leading(rows) * 2.2)
  const leaves: Leaf[] = []
  let plain: Line[] = []
  const closePlain = () => {
    if (plain.length > 0) {
      leaves.push({ rows: plain, table: false })
      plain = []
    }
  }
  let i = 0
  while (i < rows.length) {
    // The longest run of rows from here on that shares a gutter. A wide
    // stretch of white across the page ends it: what is below is another
    // part of the page.
    let common = frees[i]!
    let end = i
    let gutters: Interval[] = guttersOf(rows.slice(i, i + 1), common, wide)
    for (let j = i + 1; j < rows.length; j++) {
      if (rows[j]!.y - (rows[j - 1]!.y + rows[j - 1]!.h) > apart) {
        break
      }
      const next = intersect(common, frees[j]!)
      const found = guttersOf(rows.slice(i, j + 1), next, wide)
      if (found.length === 0 && gutters.length > 0) {
        break
      }
      common = next
      if (found.length > 0) {
        gutters = found
        end = j
      } else if (j - i > 3) {
        // Rows with no gutter yet are not kept waiting for one for long.
        break
      }
    }
    if (gutters.length === 0 || end === i || depth > 6) {
      plain.push(rows[i]!)
      i++
      continue
    }
    closePlain()
    const band = rows.slice(i, end + 1)
    const within = band.flatMap((row) => row.words)
    const strips = [
      ...gutters.map(([from], index) =>
        within.filter(
          (word) =>
            word.x + word.w <= from + 0.5 &&
            (index === 0 || word.x >= gutters[index - 1]![1] - 0.5)
        )
      ),
      within.filter((word) => word.x >= gutters.at(-1)![1] - 0.5),
    ].filter((strip) => strip.length > 0)
    // Three columns or more of a few words a cell, most cells filled, are
    // a table, which is read row by row.
    const filled = strips.reduce((sum, strip) => sum + linesOf(strip).length, 0)
    if (
      strips.length >= 3 &&
      band.length >= 3 &&
      filled >= strips.length * band.length * 0.6 &&
      within.length / (strips.length * band.length) <= 5
    ) {
      leaves.push({ rows: band, table: true })
    } else {
      for (const strip of strips) {
        leaves.push(...flow(strip, em, depth + 1))
      }
    }
    i = end + 1
  }
  closePlain()
  return leaves
}

/** The size of most of the page's letters. */
export function bodySize(words: readonly Word[]): number {
  const letters = new Map<number, number>()
  for (const word of words) {
    const size = Math.round(word.size * 2) / 2
    letters.set(size, (letters.get(size) ?? 0) + word.text.length)
  }
  let most = 0
  let body = 10
  for (const [size, count] of letters) {
    if (count > most) {
      most = count
      body = size
    }
  }
  return body
}

const textOf = (lines: readonly Line[]) =>
  lines.map((line) => line.words.map((word) => word.text).join(" ")).join(" ")

/** A line that runs along the top or bottom of every page, with its numbers
 * taken out, so that it is the same from page to page. */
export function furnitureKey(text: string): string {
  return text.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim()
}

const NUMBER =
  /^[-–—\s|]*(?:page\s*)?(?:\d{1,4}|[ivxlc]{1,7})(?:\s*(?:of|\/)\s*\d{1,4})?[-–—\s|]*$/i
// How the caption of a figure or a table opens.
const CAPTION = /^(?:fig(?:ure)?|table|chart|exhibit|plate)\.?\s+\d+[.:\s]/i
const FOOTNOTE_START = /^(?:\d{1,3}|[*†‡§¶])\S*/

type Page = {
  width: number
  height: number
  /** The first page of its document. */
  first?: boolean
  /** Lines found at the top or bottom of the pages around it. */
  furniture?: ReadonlySet<string>
}

/** What a block found by geometry is, from where it is and how it looks. */
function kindOf(lines: readonly Line[], page: Page, body: number): Kind {
  const box = boxOf(lines)
  const text = textOf(lines)
  const size = median(lines.flatMap((line) => line.words.map((w) => w.size)))
  const top = box.y + box.h < page.height * 0.09
  const bottom = box.y > page.height * 0.91
  const nearEdge =
    box.y + box.h < page.height * 0.15 || box.y > page.height * 0.85
  if ((top || bottom || nearEdge) && lines.length === 1 && NUMBER.test(text)) {
    return "number"
  }
  if (nearEdge && page.furniture?.has(furnitureKey(text)) === true) {
    return box.y < page.height / 2 ? "header" : "footer"
  }
  if ((top || bottom) && lines.length <= 2 && size <= body * 1.05) {
    return top ? "header" : "footer"
  }
  if (lines.length <= 6 && CAPTION.test(text)) {
    return "figure_title"
  }
  if (lines.length <= 3 && size >= body * 1.15 && text.length < 200) {
    return page.first === true && size >= body * 1.5
      ? "doc_title"
      : "paragraph_title"
  }
  if (
    size <= body * 0.92 &&
    box.y > page.height * 0.6 &&
    FOOTNOTE_START.test(lines[0]?.words[0]?.text ?? "")
  ) {
    return "footnote"
  }
  return "text"
}

/** The paragraphs of a stretch of rows: cut where they stand apart, or where
 * the size of the letters changes. */
function paragraphsOf(rows: readonly Line[]): Line[][] {
  const usual = leading(rows)
  const paragraphs: Line[][] = []
  let current: Line[] = []
  rows.forEach((row, i) => {
    const before = rows[i - 1]
    if (before !== undefined) {
      const size = median(row.words.map((word) => word.size))
      const sizeBefore = median(before.words.map((word) => word.size))
      const gap = row.y - (before.y + before.h)
      if (
        gap > Math.max(usual * 1.5, usual + size * 0.35) ||
        // Lines this far apart are never one paragraph, however few.
        (rows.length < 4 && gap > size * 1.5) ||
        Math.abs(size - sizeBefore) > Math.max(size, sizeBefore) * 0.12
      ) {
        paragraphs.push(current)
        current = []
      }
    }
    current.push(row)
  })
  if (current.length > 0) {
    paragraphs.push(current)
  }
  return paragraphs
}

function byGeometry(words: readonly Word[], page: Page): Block[] {
  const body = bodySize(words)
  const blocks: Block[] = []
  for (const leaf of flow(words, body)) {
    if (leaf.table) {
      blocks.push({ ...boxOf(leaf.rows), kind: "table", lines: leaf.rows })
      continue
    }
    for (const lines of paragraphsOf(leaf.rows)) {
      blocks.push({ ...boxOf(lines), kind: kindOf(lines, page, body), lines })
    }
  }
  // What follows a footnote down the page, as small, is more of it.
  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i]!
    const before = blocks[i - 1]!
    if (
      before.kind === "footnote" &&
      block.kind === "text" &&
      block.y >= before.y &&
      median(block.lines.flatMap((line) => line.words.map((w) => w.size))) <=
        body * 0.92
    ) {
      block.kind = "footnote"
    }
  }
  return blocks
}

// Regions that sit inside a line of text, not around a block of the page.
const INLINE = new Set<Kind>(["inline_formula"])
// How far outside a region a word's middle may be and still belong to it.
const SLACK = 2
// Words left over by the model are read when there are this many of them
// together, as a paragraph it missed is.
const MISSED_WORDS = 12

function byRegions(
  words: readonly Word[],
  regions: readonly Region[],
  page: Page
): Block[] {
  const held = regions.filter((region) => !INLINE.has(region.kind))
  const inside: Word[][] = held.map(() => [])
  const left: Word[] = []
  for (const word of words) {
    const x = word.x + word.w / 2
    const y = word.y + word.h / 2
    // The smallest region around its middle.
    let best = -1
    held.forEach((region, index) => {
      if (
        x >= region.x - SLACK &&
        x <= region.x + region.w + SLACK &&
        y >= region.y - SLACK &&
        y <= region.y + region.h + SLACK &&
        (best === -1 || region.w * region.h < held[best]!.w * held[best]!.h)
      ) {
        best = index
      }
    })
    if (best === -1) {
      left.push(word)
    } else {
      inside[best]!.push(word)
    }
  }
  const blocks: Block[] = held.map((region, index) => {
    const lines = linesOf(inside[index]!)
    const { x, y, w, h } = region
    return { x, y, w, h, kind: region.kind, lines }
  })
  // A stretch of text the model missed goes after the block above it.
  for (const missed of byGeometry(left, page)) {
    const count = missed.lines.reduce((sum, line) => sum + line.words.length, 0)
    if (missed.kind !== "text" || count < MISSED_WORDS) {
      continue
    }
    let after = -1
    blocks.forEach((block, index) => {
      const overlaps =
        Math.min(block.x + block.w, missed.x + missed.w) -
          Math.max(block.x, missed.x) >
        0
      if (overlaps && block.y + block.h / 2 <= missed.y) {
        after = index
      }
    })
    blocks.splice(after + 1, 0, missed)
  }
  return blocks
}

/**
 * The blocks of a page in the order they are read. With no regions, or none
 * that hold any of the words, geometry alone tells them.
 */
export function layOut(
  words: readonly Word[],
  page: Page,
  regions: readonly Region[] | null
): Block[] {
  if (regions !== null && regions.length > 0) {
    const blocks = byRegions(words, regions, page)
    if (words.length === 0 || blocks.some((block) => block.lines.length > 0)) {
      return blocks
    }
  }
  return byGeometry(words, page)
}
