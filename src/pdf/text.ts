// The text of a page as it is read aloud, and where each of its words is on
// the page.

import { afterCell, afterName, SAID } from "@/lib/tables"

import type { Block, Kind, Line, Reads, Table, Word } from "./types"

/** A word of the page, and where it is in the page's spoken text. */
export type Placed = {
  at: number
  end: number
  word: Word
  /** Which of the page's blocks it is in. */
  block: number
}

export type PageText = { spoken: string; places: Placed[] }

const ALWAYS = new Set<Kind>([
  "abstract",
  "algorithm",
  "content",
  "doc_title",
  "paragraph_title",
  "text",
])
const OPTIONAL: Partial<Record<Kind, keyof Reads>> = {
  figure_title: "captions",
  vision_footnote: "captions",
  footnote: "footnotes",
  // Notes in the margin.
  aside_text: "footnotes",
  display_formula: "formulas",
  table: "tables",
  reference: "references",
  reference_content: "references",
}

/** Whether a block of a kind is read aloud, by what the reader has set. */
export function isRead(kind: Kind, reads: Reads): boolean {
  const option = OPTIONAL[kind]
  return ALWAYS.has(kind) || (option !== undefined && reads[option])
}

// Kinds whose blocks can be two halves of one paragraph, cut by the end of a
// column.
export const PROSE = new Set<Kind>(["text", "abstract", "reference_content"])
// A word that ends its sentence, or at least its clause.
export const CLOSED = /[.!?:;…。！？]["”’»)\]]*$/
// A word cut in two by the end of its line.
export const HYPHENATED = /\p{L}{2,}[-\u00AD\u2010]$/u
// Dots that lead the eye across a table of contents, and rules.
const LEADER = /^[.·•_\-–—=]{3,}$/

type Read = { word: Word; startsLine: boolean }

const textOf = (words: readonly Read[]) =>
  words.map(({ word }) => word.text).join(" ")

/** The words of lines that are read, each with whether it opens a line. */
const wordsOf = (lines: readonly Line[], marks: boolean): Read[] =>
  lines.flatMap((line, row) =>
    line.words
      .filter(
        (word) => (marks || word.raised !== true) && !LEADER.test(word.text)
      )
      .map((word, column) => ({ word, startsLine: column === 0 && row > 0 }))
  )

/**
 * The spoken text of a page's blocks: the words of each block that is read,
 * its lines run together and a word cut at the end of a line made whole,
 * the blocks set apart as paragraphs. A caption, a table or a footnote that
 * stands in the middle of a sentence, between the two columns it runs
 * across, is read once the sentence has ended. A table is read row by row,
 * each cell after the name of its column.
 */
export function pageText(blocks: readonly Block[], reads: Reads): PageText {
  let spoken = ""
  const places: Placed[] = []
  let before: { kind: Kind; last: string } | null = null
  // The last word placed ends its line with a hyphen.
  let cut = false

  /** Says words one after another, after `lead` when anything is said yet. */
  const run = (words: readonly Read[], block: number, lead: string) => {
    words.forEach(({ word, startsLine }, position) => {
      const opens = position === 0
      if (
        cut &&
        (startsLine || (opens && lead === " ")) &&
        /^\p{Ll}/u.test(word.text)
      ) {
        // The second half of the word the line above ends with, which is
        // read whole, without its hyphen.
        spoken = spoken.slice(0, -1)
        places.at(-1)!.end = spoken.length
      } else if (!opens) {
        spoken += " "
      } else if (spoken !== "") {
        spoken += lead
      }
      const at = spoken.length
      spoken += word.text
      places.push({ at, end: spoken.length, word, block })
      cut = HYPHENATED.test(word.text)
    })
  }

  const cellsOf = (row: readonly Line[][]) =>
    row.map((cell) => wordsOf(cell, reads.marks))

  /** A table's rows, each a line: every cell after the name of its column. */
  const sayTable = (index: number, table: Table) => {
    const names =
      table.header && table.rows.length > 1 ? cellsOf(table.rows[0]!) : null
    for (const row of names === null ? table.rows : table.rows.slice(1)) {
      const cells = cellsOf(row)
      const last = cells.findLastIndex((cell) => cell.length > 0)
      let lead = "\n\n"
      cells.forEach((cell, column) => {
        if (cell.length === 0) {
          return
        }
        const name = names?.[column] ?? []
        if (name.some(({ word }) => SAID.test(word.text))) {
          cut = false
          run(name, index, lead)
          spoken += afterName(textOf(name))
          lead = " "
        }
        cut = false
        run(cell, index, lead)
        lead = " "
        spoken += afterCell(textOf(cell), {
          last: column === last,
          named: names !== null,
          columns: cells.length,
        })
      })
    }
    cut = false
    before = { kind: "table", last: "." }
  }

  const say = (index: number) => {
    const block = blocks[index]!
    if (block.table !== undefined) {
      sayTable(index, block.table)
      return
    }
    const words = wordsOf(block.lines, reads.marks)
    const first = words[0]?.word.text
    if (first === undefined) {
      return
    }
    // A paragraph that the end of a column cut in two is read as one.
    const runsOn =
      before !== null &&
      PROSE.has(before.kind) &&
      before.kind === block.kind &&
      !CLOSED.test(before.last) &&
      /^\p{Ll}/u.test(first)
    if (!runsOn) {
      cut = false
    }
    run(words, index, runsOn ? " " : "\n\n")
    before = { kind: block.kind, last: words.at(-1)!.word.text }
  }

  // Blocks kept back while the sentence before them is still open.
  let waiting: number[] = []
  const sayWaiting = () => {
    for (const index of waiting) {
      say(index)
    }
    waiting = []
  }
  blocks.forEach((block, index) => {
    if (!isRead(block.kind, reads)) {
      return
    }
    const open =
      before !== null && PROSE.has(before.kind) && !CLOSED.test(before.last)
    if (!PROSE.has(block.kind)) {
      // A formula is a part of the sentence that leads to it.
      if (
        open &&
        !["display_formula", "paragraph_title"].includes(block.kind)
      ) {
        waiting.push(index)
      } else {
        sayWaiting()
        say(index)
      }
      return
    }
    const first = wordsOf(block.lines, reads.marks)[0]?.word.text ?? ""
    if (open && before?.kind === block.kind && /^\p{Ll}/u.test(first)) {
      say(index)
      // Once this block has closed the sentence, what waited is read.
      if (CLOSED.test(before.last)) {
        sayWaiting()
      }
    } else {
      sayWaiting()
      say(index)
    }
  })
  sayWaiting()
  return { spoken, places }
}
