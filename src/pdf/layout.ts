// The blocks of a page, in the order they are read, from its words: by the
// regions the layout model found, or else by geometry alone, which tells
// columns from the white space that runs down between them.

import { chartsIn } from "./charts"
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

const sizeOf = (row: Line) => median(row.words.map((word) => word.size))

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

function byGeometry(all: readonly Word[], page: Page): Block[] {
  const body = bodySize(all)
  const blocks: Block[] = []
  // The labels of a chart are no part of the text around it.
  const every = linesOf(all)
  const charted = new Set<Word>()
  for (const chart of chartsIn(every, body)) {
    const rows = chart.map((index) => every[index]!)
    blocks.push({ ...boxOf(rows), kind: "chart", lines: rows })
    for (const row of rows) {
      for (const word of row.words) {
        charted.add(word)
      }
    }
  }
  const words = all.filter((word) => !charted.has(word))
  for (const leaf of flow(words, body)) {
    if (leaf.table !== null) {
      blocks.push({
        ...boxOf(leaf.rows),
        kind: "table",
        lines: leaf.rows,
        table: leaf.table,
      })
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

/**
 * What stands above or below the rows of a table within its region, such as
 * a title: read as lines.
 */
const outside = (lines: Line[]): Block[] =>
  lines.length === 0 ? [] : [{ ...boxOf(lines), kind: "table", lines }]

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
  const blocks: Block[] = held.flatMap((region, index): Block[] => {
    const lines = linesOf(inside[index]!)
    const { x, y, w, h } = region
    const found = region.kind === "table" ? tableOf(lines, true) : null
    if (found === null) {
      return [{ x, y, w, h, kind: region.kind, lines }]
    }
    return outside(lines.slice(0, found.from)).concat(
      { x, y, w, h, kind: "table", lines, table: found.table },
      outside(lines.slice(found.to))
    )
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
