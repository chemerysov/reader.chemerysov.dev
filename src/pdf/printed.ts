// The words of a page as they are printed, read aloud or not, in the order
// they are selected and copied in, and the text a stretch of them makes.

import { sorted } from "@/lib/sorted"

import { CLOSED, HYPHENATED, PROSE, type PageText } from "./text"
import type { Block, Box, Kind, Line, Table, Word } from "./types"

/** A word of the page, laid over its print. */
export type Printed = {
  word: Word
  /** Where it is in the spoken text, or null for one that is not read. */
  at: number | null
  kind: Kind
  /** Which of the page's blocks, and of its lines, it is in. */
  block: number
  line: number
  /** Where it is in a table. */
  cell?: { row: number; column: number }
  /** The name of a column said again for a later row: lit up as it is read,
   *  and neither selected nor copied. */
  echo: boolean
}

type Placing = Omit<Printed, "at" | "echo">

// What stands around the text. It is copied only where nothing else is
// selected, so that a paragraph copied over the end of a page is whole.
const ASIDE = new Set<Kind>([
  "aside_text",
  "chart",
  "footer",
  "footer_image",
  "header",
  "header_image",
  "image",
  "number",
  "seal",
  "vertical_text",
])
const MARGINS = new Set<Kind>([
  "footer",
  "footer_image",
  "header",
  "header_image",
  "number",
])
// Blocks whose lines are lines of their own.
const VERBATIM = new Set<Kind>(["algorithm", "content"])

const isTable = (block: Block): block is Block & { table: Table } =>
  block.table !== undefined

/** The words of each block, in the order they are printed. */
function wordsOf(blocks: readonly Block[]): Placing[][] {
  let count = 0
  return blocks.map((block, index) => {
    const words: Placing[] = []
    const add = (lines: readonly Line[], cell?: Printed["cell"]) => {
      for (const { words: inLine } of lines) {
        const line = count++
        for (const word of inLine) {
          words.push({
            word,
            kind: block.kind,
            block: index,
            line,
            ...(cell !== undefined && { cell }),
          })
        }
      }
    }
    if (isTable(block)) {
      block.table.rows.forEach((cells, row) =>
        cells.forEach((lines, column) => add(lines, { row, column }))
      )
    } else {
      add(block.lines)
    }
    return words
  })
}

const overlap = (a: Box, b: Box) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0

const middleOf = (box: Box) => box.y + box.h / 2

/**
 * The blocks in the order they are selected in: those that are read as they
 * are read, and each of the others after the one it is printed under.
 */
export function orderOf(blocks: readonly Block[], text: PageText): number[] {
  const read = [...new Set(text.places.map((place) => place.block))]
  const others = blocks.flatMap((block, index) => {
    if (read.includes(index)) {
      return []
    }
    // A page's number and its running heads stand over or under it all.
    const under = MARGINS.has(block.kind)
      ? []
      : read.filter((each) => overlap(blocks[each]!, block))
    const among = under.length > 0 ? under : read
    let after = -1
    let nearest = -Infinity
    let next = Infinity
    for (const each of among) {
      const box = blocks[each]!
      if (middleOf(box) <= middleOf(block)) {
        if (box.y + box.h > nearest) {
          nearest = box.y + box.h
          after = read.indexOf(each)
        }
      } else if (nearest === -Infinity && box.y < next) {
        // Above them all: before the first of them.
        next = box.y
        after = read.indexOf(each) - 1
      }
    }
    return [{ index, after }]
  })
  const inOrder = sorted(
    others,
    (a, b) =>
      middleOf(blocks[a.index]!) - middleOf(blocks[b.index]!) ||
      a.index - b.index
  )
  const following = (at: number) =>
    inOrder.filter(({ after }) => after === at).map(({ index }) => index)
  return [-1, ...read].flatMap((index, at) =>
    index === -1 ? following(-1) : [index].concat(following(at - 1))
  )
}

/** Every word of a page, each with its place in what is read, if it has one. */
export function printedOf(blocks: readonly Block[], text: PageText): Printed[] {
  const words = wordsOf(blocks)
  const printed: Printed[] = []
  for (const block of orderOf(blocks, text)) {
    const inBlock = words[block]!
    const table = blocks[block]!.table
    const names =
      table?.header === true && table.rows.length > 1
        ? new Set(inBlock.filter((each) => each.cell?.row === 0))
        : null
    const byWord = new Map(inBlock.map((each) => [each.word, each]))
    // Each word once, where it is printed, with its place if it has one.
    let next = 0
    const take = (until: Word | null) => {
      for (; next < inBlock.length; next++) {
        const each = inBlock[next]!
        if (each.word === until) {
          break
        }
        printed.push({ ...each, at: null, echo: false })
      }
    }
    for (const place of text.places) {
      if (place.block !== block) {
        continue
      }
      const each = byWord.get(place.word)!
      if (names?.has(each) === true) {
        printed.push({ ...each, at: place.at, echo: true })
      } else {
        take(place.word)
        printed.push({ ...each, at: place.at, echo: false })
        next++
      }
    }
    take(null)
  }
  return printed
}

/** A word that was selected, or the part of it from one letter to another. */
export type Picked = { page: number; piece: Printed; from: number; to: number }

/** The words selected that are copied, and shown as selected. */
export function kept(picked: readonly Picked[]): Picked[] {
  const words = picked.filter(({ piece }) => !piece.echo)
  const text = words.filter(({ piece }) => !ASIDE.has(piece.kind))
  return text.length > 0 ? text : words
}

const DENSE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303F\uFF00-\uFFEF]/u
const BULLET = /^[•◦▪▫‣⁃●○■□·]$/

/** Whether a word cut by the end of a line goes on in the next. */
const goesOn = (before: string, after: string) =>
  HYPHENATED.test(before) && /^\p{Ll}/u.test(after)

/** What stands between two words, one selected after the other. */
function between(a: Picked, b: Picked): string {
  const [before, after] = [a.piece, b.piece]
  const wrap = goesOn(before.word.text, after.word.text) ? "" : " "
  if (a.page !== b.page || before.block !== after.block) {
    // A paragraph cut in two by the end of a column or a page is one.
    return before.kind === after.kind &&
      PROSE.has(before.kind) &&
      !CLOSED.test(before.word.text) &&
      /^\p{Ll}/u.test(after.word.text)
      ? wrap
      : "\n\n"
  }
  if (before.cell !== undefined && after.cell !== undefined) {
    if (before.cell.row !== after.cell.row) {
      return "\n" + "\t".repeat(after.cell.column)
    }
    if (before.cell.column !== after.cell.column) {
      return "\t".repeat(after.cell.column - before.cell.column)
    }
  }
  if (before.line !== after.line) {
    if (VERBATIM.has(before.kind) || BULLET.test(after.word.text)) {
      return "\n"
    }
    // Chinese and Japanese put no space between words.
    return DENSE.test(before.word.text.slice(-1)) &&
      DENSE.test(after.word.text.slice(0, 1))
      ? ""
      : wrap
  }
  // A mark raised beside a word, or a sign set in another font, touches it.
  const gap = after.word.x - (before.word.x + before.word.w)
  const raised = before.word.raised === true || after.word.raised === true
  return gap < before.word.h * (raised ? 0.15 : 0.05) ? "" : " "
}

/** The text of selected words, as it is copied. */
export function copied(picked: readonly Picked[]): string {
  let text = ""
  kept(picked).forEach((each, index, all) => {
    const before = all[index - 1]
    if (before !== undefined) {
      const space = between(before, each)
      if (
        space === "" &&
        goesOn(before.piece.word.text, each.piece.word.text)
      ) {
        // Whole again, without the hyphen at the end of the line.
        text = text.slice(0, -1)
      }
      text += space
    }
    text += each.piece.word.text.slice(each.from, each.to)
  })
  return text
}
