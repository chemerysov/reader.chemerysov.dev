// The blocks of a page, in the order they are read, from its words: by the
// regions the layout model found, or else by geometry alone, which tells
// columns from the white space that runs down between them.

import { chartOf, chartsIn } from "./charts"
import { divides, entriesOf, ITEM, opensItem, withEntries } from "./entries"
import {
  boxOf,
  freeOf,
  guttersOf,
  intersect,
  type Interval,
  leading,
  linesOf,
  median,
} from "./lines"
import { type FoundTable, GUTTER, tableOf } from "./table"
import type { Block, Kind, Line, Region, Table, Word } from "./types"

type Leaf = { rows: Line[]; table: Table | null }

/** The size of a line's letters, the marks raised above them aside. */
const sizeOf = (row: Line) => {
  const words = row.words.filter((word) => word.raised !== true)
  return median((words.length > 0 ? words : row.words).map((word) => word.size))
}

/**
 * The tables among the rows, each with the rows it is made of. A table is
 * looked for wherever white runs down through a stretch of rows, however
 * narrow, and is one only if its rows and columns bear it out.
 */
function tablesIn(rows: readonly Line[], apart: number): FoundTable[] {
  const extent = boxOf(rows)
  const right = extent.x + extent.w
  const frees = rows.map((row) => freeOf(row.words, extent.x, right))
  const found: FoundTable[] = []
  let i = 0
  while (i < rows.length) {
    let common = frees[i]!
    let size = sizeOf(rows[i]!)
    let any = guttersOf([rows[i]!], common, size * GUTTER).length > 0
    let end = i
    for (let j = i + 1; j < rows.length; j++) {
      if (rows[j]!.y - (rows[j - 1]!.y + rows[j - 1]!.h) > apart) {
        break
      }
      size = Math.min(size, sizeOf(rows[j]!))
      const next = intersect(common, frees[j]!)
      const has =
        guttersOf(rows.slice(i, j + 1), next, size * GUTTER).length > 0
      if (!has && any) {
        break
      }
      common = next
      if (has) {
        any = true
        end = j
      } else if (j - i > 3) {
        break
      }
    }
    const table = end > i ? tableOf(rows.slice(i, end + 1), false) : null
    // A line close above it that keeps to the same columns shows that the
    // rows are the end of columns of text, not a table.
    const above = table === null ? undefined : rows[i + table.from - 1]
    const first = table === null ? undefined : rows[i + table.from]
    const carriedOn =
      table !== null &&
      above !== undefined &&
      first !== undefined &&
      found.at(-1)?.to !== i + table.from &&
      first.y - (above.y + above.h) <= sizeOf(first) * 0.6 &&
      table.gutters.some(
        ([start, stop]) =>
          above.words.some((word) => word.x + word.w <= start + 0.5) &&
          above.words.some((word) => word.x >= stop - 0.5)
      )
    if (table === null || carriedOn) {
      i++
    } else {
      found.push({ ...table, from: i + table.from, to: i + table.to })
      i += table.to
    }
  }
  return found
}

/**
 * Cuts words into the stretches read one after another: a table is read row
 * by row, and a stretch of rows with white space running down between its
 * columns is read column by column, each cut the same way in turn.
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
  const tables = depth > 6 ? [] : tablesIn(rows, apart)
  const leaves: Leaf[] = []
  let plain: Line[] = []
  const closePlain = () => {
    if (plain.length > 0) {
      leaves.push({ rows: plain, table: null })
      plain = []
    }
  }
  let i = 0
  while (i < rows.length) {
    const table = tables.find((each) => each.from === i)
    if (table !== undefined) {
      closePlain()
      leaves.push({ rows: rows.slice(i, table.to), table: table.table })
      i = table.to
      continue
    }
    // Columns end where the next table begins.
    const limit = tables.find((each) => each.from > i)?.from ?? rows.length
    // The longest run of rows from here on that shares a gutter. A wide
    // stretch of white across the page ends it: what is below is another
    // part of the page.
    let common = frees[i]!
    let end = i
    let gutters: Interval[] = guttersOf(rows.slice(i, i + 1), common, wide)
    for (let j = i + 1; j < limit; j++) {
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
    gutters = gutters.filter((gutter) =>
      divides(rows.slice(i, end + 1), gutter)
    )
    if (gutters.length === 0 || end === i || depth > 6) {
      plain.push(rows[i]!)
      i++
      continue
    }
    closePlain()
    const within = rows.slice(i, end + 1).flatMap((row) => row.words)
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
    for (const strip of strips) {
      leaves.push(...flow(strip, em, depth + 1))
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
const CLOSED = /[.!?:;…。！？]["”’»)\]]*$/
const FOOTNOTE_START = /^(?:\d{1,3}|[*†‡§¶])\S*/

export type Page = {
  width: number
  height: number
  /** The first page of its document. */
  first?: boolean
  /** Lines found at the top or bottom of the pages around it. */
  furniture?: ReadonlySet<string>
}

/** What a block found by geometry is, from where it is and how it looks. */
export function kindOf(lines: readonly Line[], page: Page, body: number): Kind {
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

/** Whether a line opens with the raised mark of a note. */
const opensNote = (row: Line | undefined) =>
  row?.words[0]?.raised === true && row.words.length > 1

/** A paragraph, and whether white sets it apart from those around it. */
type Paragraph = { lines: Line[]; apart: boolean }

/** The paragraphs of a stretch of rows: cut where they stand apart, where the
 * size of the letters changes, and between one note or item and the next. */
function paragraphsOf(rows: readonly Line[]): Paragraph[] {
  const usual = leading(rows)
  const common = median(rows.map(sizeOf))
  const paragraphs: Paragraph[] = []
  let current: Line[] = []
  let apart = true
  rows.forEach((row, i) => {
    const before = rows[i - 1]
    if (before !== undefined) {
      const size = sizeOf(row)
      const sizeBefore = sizeOf(before)
      const gap = row.y - (before.y + before.h)
      // A title over smaller text has more white between its own lines.
      const title =
        size > common * 1.15 &&
        Math.abs(size - sizeBefore) < size * 0.03 &&
        gap < size * 0.5
      if (
        (!title && gap > Math.max(usual * 1.5, usual + size * 0.35)) ||
        // Lines this far apart are never one paragraph, however few.
        (rows.length < 4 && gap > size * 1.5) ||
        (opensNote(row) && opensNote(current[0])) ||
        Math.abs(size - sizeBefore) > Math.max(size, sizeBefore) * 0.12
      ) {
        paragraphs.push({ lines: current, apart })
        current = []
        apart = true
      } else if (opensItem(row, before)) {
        paragraphs.push({ lines: current, apart: false })
        current = []
        apart = false
      }
    }
    current.push(row)
  })
  if (current.length > 0) {
    paragraphs.push({ lines: current, apart })
  }
  return paragraphs
}

/** An entry as a block of its own. */
const entryBlock = (words: Word[]): Block => {
  const lines = linesOf(words)
  return { ...boxOf(lines), kind: "text", lines }
}

/** The entries among words that are in no table, chart or the like. */
function entriesAmong(words: readonly Word[], body: number) {
  const rows = linesOf(words)
  const apart = Math.max(body * 2, leading(rows) * 2.2)
  const tabled = new Set(
    tablesIn(rows, apart).flatMap(({ from, to }) =>
      Array.from({ length: to - from }, (_, index) => from + index)
    )
  )
  const entries = entriesOf(rows, body, tabled)
  const held = new Set(entries.flatMap((entry) => entry.words))
  return { entries, rest: words.filter((word) => !held.has(word)) }
}

export function byGeometry(all: readonly Word[], page: Page): Block[] {
  const body = bodySize(all)
  const blocks: Block[] = []
  // The labels of a chart are no part of the text around it.
  const every = linesOf(all)
  const charted = new Set<Word>()
  for (const chart of chartsIn(every, body)) {
    const rows = chart.map((index) => every[index]!)
    const table = chartOf(rows)
    blocks.push({
      ...boxOf(rows),
      kind: "chart",
      lines: rows,
      ...(table !== null && { table }),
    })
    for (const row of rows) {
      for (const word of row.words) {
        charted.add(word)
      }
    }
  }
  const { entries, rest } = entriesAmong(
    all.filter((word) => !charted.has(word)),
    body
  )
  for (const leaf of flow(rest, body)) {
    if (leaf.table !== null) {
      blocks.push({
        ...boxOf(leaf.rows),
        kind: "table",
        lines: leaf.rows,
        table: leaf.table,
      })
      continue
    }
    for (const { lines, apart } of paragraphsOf(leaf.rows)) {
      const kind = kindOf(lines, page, body)
      blocks.push({
        ...boxOf(lines),
        // An item at the foot of the page is one of its list.
        kind: apart || !RUNNING.has(kind) ? kind : "text",
        lines,
      })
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
  return withEntries(blocks, entries, entryBlock)
}

// Regions that sit inside a line of text, not around a block of the page.
const INLINE = new Set<Kind>(["inline_formula"])
// How far outside a region a word's middle may be and still belong to it.
const SLACK = 2
// A word this near to one of a region's, in shares of its size, is on the
// same line as it.
const BESIDE = 0.8
const RUNNING = new Set<Kind>(["footer", "header", "number"])
// The parts of running text, which is read down the page.
const FLOWING = new Set<Kind>([
  "abstract",
  "content",
  "doc_title",
  "paragraph_title",
  "text",
])
// How a note opens that the model took for the foot of the page.
const NOTE_MARK = /^(?:\d{1,2}|[*†‡§¶]{1,3})$/
const MARGINS = new Set<Kind>(["footer", "number"])

/**
 * What stands above or below the rows of a table within its region, such as
 * a title: read as lines.
 */
const outside = (lines: Line[]): Block[] =>
  lines.length === 0 ? [] : [{ ...boxOf(lines), kind: "table", lines }]

/**
 * Puts blocks that were missed among the others: each after the one above
 * it, what stands over them all before them, and the foot of the page last.
 */
export function placed(
  blocks: readonly Block[],
  missed: readonly Block[],
  page: Page
): Block[] {
  const all = [...blocks]
  for (const block of missed) {
    if (MARGINS.has(block.kind) && block.y > page.height / 2) {
      all.push(block)
      continue
    }
    let after = -1
    all.forEach((each, index) => {
      const overlaps =
        Math.min(each.x + each.w, block.x + block.w) -
          Math.max(each.x, block.x) >
        0
      if (overlaps && each.y + each.h / 2 <= block.y) {
        after = index
      }
    })
    all.splice(after + 1, 0, block)
  }
  return all
}

/** Gives the words just outside a region, on one of its lines, to it. */
function takeIn(left: Word[], inside: Word[][]): Word[] {
  let rest = left
  // One word may bring in the next.
  for (let pass = 0; pass < 12 && rest.length > 0; pass++) {
    const still = rest.filter((word) => {
      const middle = word.y + word.h / 2
      const home = inside.find((words) =>
        words.some(
          (other) =>
            Math.abs(other.y + other.h / 2 - middle) < word.size * 0.35 &&
            Math.max(
              other.x - (word.x + word.w),
              word.x - (other.x + other.w)
            ) <
              word.size * BESIDE
        )
      )
      home?.push(word)
      return home === undefined
    })
    if (still.length === rest.length) {
      break
    }
    rest = still
  }
  return rest
}

/** Whether one box lies in another, or nearly. */
const isIn = (inner: Region, outer: Region) => {
  const x = inner.x + inner.w / 2
  const y = inner.y + inner.h / 2
  return (
    inner.w * inner.h < outer.w * outer.h &&
    x > outer.x &&
    x < outer.x + outer.w &&
    y > outer.y &&
    y < outer.y + outer.h
  )
}

/** A table that paragraphs and headings lie in is none: the model is unsure. */
const isMistaken = (region: Region, regions: readonly Region[]) =>
  region.kind === "table" &&
  regions.filter((other) => FLOWING.has(other.kind) && isIn(other, region))
    .length >= 3

/**
 * The blocks in the order given, but for running text, of which no part is
 * read before one that stands above it in the same column, and for the foot
 * of the page, which comes last.
 */
function downwards(all: readonly Block[], page: Page): Block[] {
  const isFoot = ({ kind, y }: Block) =>
    MARGINS.has(kind) && y > page.height / 2
  const blocks = all.filter((block) => !isFoot(block))
  const boxes = blocks.map((block) =>
    FLOWING.has(block.kind) && block.lines.length > 0
      ? boxOf(block.lines)
      : null
  )
  const isAbove = (first: number, second: number) => {
    const [a, b] = [boxes[first], boxes[second]]
    if (a == null || b == null) {
      return false
    }
    const shared = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
    return (
      shared > Math.min(a.w, b.w) * 0.7 &&
      a.y + a.h / 2 < b.y &&
      a.y + a.h < b.y + b.h / 2
    )
  }
  const left = blocks.map((_, index) => index)
  const out: Block[] = []
  while (left.length > 0) {
    const next = left.findIndex(
      (index) => !left.some((other) => other !== index && isAbove(other, index))
    )
    const [index = 0] = left.splice(Math.max(0, next), 1)
    out.push(blocks[index]!)
  }
  return [...out, ...all.filter(isFoot)]
}

/** Where the text of a line begins, after the dot of an item. */
const opening = (line: Line) =>
  line.words.find((word, index) => index > 0 || !ITEM.test(word.text))?.x ??
  line.x

/** Paragraphs made whole that the model took for several, line by line. */
function joined(blocks: readonly Block[]): Block[] {
  const out: Block[] = []
  for (const block of blocks) {
    const above = out.at(-1)
    const last = above?.lines.at(-1)
    const [first] = block.lines
    if (
      above !== undefined &&
      last !== undefined &&
      first !== undefined &&
      above.kind === "text" &&
      block.kind === "text" &&
      above.table === undefined &&
      block.table === undefined
    ) {
      const size = sizeOf(first)
      const lines = [...above.lines, ...block.lines]
      const extent = boxOf(lines)
      const gap = first.y - (last.y + last.h)
      const column = Math.max(
        ...blocks.flatMap(({ kind, x, w }) =>
          kind === "text" && Math.abs(x - extent.x) < size * 2 ? [w] : []
        )
      )
      if (
        !CLOSED.test(last.words.at(-1)!.text) &&
        !opensItem(first, last) &&
        Math.abs(sizeOf(last) - size) < size * 0.05 &&
        gap > -size * 0.5 &&
        gap < size * 0.5 &&
        Math.abs(opening(last) - opening(first)) < size * 0.5 &&
        // A full line of running text, not one of a list.
        last.words.length >= 5 &&
        last.x + last.w > extent.x + column * 0.85
      ) {
        out[out.length - 1] = { ...above, ...extent, lines }
        continue
      }
    }
    out.push(block)
  }
  return out
}

function byRegions(
  all: readonly Word[],
  regions: readonly Region[],
  page: Page
): Block[] {
  const held = regions.filter(
    (region) => !INLINE.has(region.kind) && !isMistaken(region, regions)
  )
  // Entries stand in running text, not in what the model tells from it.
  const apart = held.filter((region) => !FLOWING.has(region.kind))
  const running = all.filter(
    (word) =>
      !apart.some(
        (region) =>
          word.x + word.w / 2 > region.x - SLACK &&
          word.x + word.w / 2 < region.x + region.w + SLACK &&
          word.y + word.h / 2 > region.y - SLACK &&
          word.y + word.h / 2 < region.y + region.h + SLACK
      )
  )
  const { entries } = entriesAmong(running, bodySize(all))
  const set = new Set(entries.flatMap((entry) => entry.words))
  const words = all.filter((word) => !set.has(word))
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
  const missed = takeIn(left, inside)
  const blocks: Block[] = held.flatMap((region, index): Block[] => {
    const lines = linesOf(inside[index]!)
    const { x, y, w, h } = region
    if (region.kind === "table") {
      const found = tableOf(lines, true)
      if (found !== null) {
        return outside(lines.slice(0, found.from)).concat(
          { x, y, w, h, kind: "table", lines, table: found.table },
          outside(lines.slice(found.to))
        )
      }
    }
    if (region.kind === "chart") {
      const table = chartOf(lines)
      return [
        { x, y, w, h, kind: "chart", lines, ...(table !== null && { table }) },
      ]
    }
    const [first] = lines
    const isNote =
      region.kind === "footnote" ||
      (region.kind === "footer" &&
        first !== undefined &&
        first.words.length > 3 &&
        NOTE_MARK.test(first.words[0]!.text))
    if (!isNote) {
      return [{ x, y, w, h, kind: region.kind, lines }]
    }
    // Each note by itself.
    const notes: Line[][] = []
    for (const line of lines) {
      if (notes.length === 0 || (opensNote(line) && opensNote(lines[0]))) {
        notes.push([line])
      } else {
        notes.at(-1)!.push(line)
      }
    }
    return notes.map((note) => {
      const box = boxOf(note)
      return { ...box, kind: "footnote", lines: note }
    })
  })
  // Nothing of a page is lost: what the model missed is told by geometry.
  const every = placed(
    // A region may hold nothing but an entry.
    blocks.filter(({ kind, lines }) => !FLOWING.has(kind) || lines.length > 0),
    byGeometry(missed, page),
    page
  )
  return withEntries(joined(downwards(every, page)), entries, entryBlock)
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
