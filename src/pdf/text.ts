// The text of a page as it is read aloud, and where each of its words is on
// the page.

import { afterCell, afterName, SAID } from "@/lib/tables"

import { isValue } from "./charts"
import type { Block, Kind, Line, Reads, Table, Word } from "./types"

/** A word of the page, and where it is in the page's spoken text. */
export type Placed = {
  at: number
  end: number
  word: Word
  /** Which of the page's blocks it is in. */
  block: number
  /**
   * It is in the name of a table's column, said before a cell under it: the
   * view does not go there as it is said, nor back down for the cell.
   */
  isName: boolean
}

export type PageText = { spoken: string; places: Placed[] }

const ALWAYS = new Set<Kind>([
  "abstract",
  "algorithm",
  "content",
  "doc_title",
  "paragraph_title",
  "text",
  "vertical_text",
])
const OPTIONAL: Partial<Record<Kind, keyof Reads>> = {
  figure_title: "captions",
  vision_footnote: "captions",
  footnote: "footnotes",
  // Notes in the margin.
  aside_text: "footnotes",
  display_formula: "formulas",
  formula_number: "formulas",
  chart: "charts",
  image: "charts",
  seal: "charts",
  footer: "running",
  footer_image: "running",
  header: "running",
  header_image: "running",
  number: "running",
  table: "tables",
  reference: "references",
  reference_content: "references",
}

// What runs along the top and the bottom of every page.
const RUNNING = new Set<Kind>([
  "footer",
  "footer_image",
  "header",
  "header_image",
  "number",
])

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
// A number or a name cut after its own hyphen: 84-77, SOR/2011-17.
const JOINT = /[\p{L}\p{N}][-\u2010]$/u
// Dots that lead the eye across a table of contents, and rules.
const LEADER = /^[.·•_\-–—=]{3,}$/

type Read = { word: Word; startsLine: boolean }

const textOf = (words: readonly Read[]) =>
  words.map(({ word }) => word.text).join(" ")

const bare = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")

/**
 * Tells the hyphen of a compound from one that cuts a word at the end of its
 * line: both halves stand by themselves elsewhere on the page, and the two
 * never as one word.
 */
function compoundsOf(blocks: readonly Block[]) {
  const known = new Set<string>()
  for (const { lines } of blocks) {
    lines.forEach((line, row) => {
      const after = lines[row - 1]?.words.at(-1)?.text ?? ""
      line.words.forEach((word, column) => {
        const half =
          HYPHENATED.test(word.text) || (column === 0 && HYPHENATED.test(after))
        if (!half) {
          known.add(bare(word.text))
        }
      })
    })
  }
  return (first: string, second: string): boolean => {
    const [a, b] = [bare(first), bare(second)]
    return (
      known.has(a) &&
      !known.has(a + b) &&
      // Of one or of many: a set, the sets.
      [b, `${b}s`, b.replace(/s$/, "")].some((form) => known.has(form))
    )
  }
}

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
  const isCompound = compoundsOf(blocks)

  /** Says words one after another, after `lead` when anything is said yet. */
  const run = (
    words: readonly Read[],
    block: number,
    lead: string,
    isName = false
  ) => {
    words.forEach(({ word, startsLine }, position) => {
      const opens = position === 0
      if (
        cut &&
        (startsLine || (opens && lead === " ")) &&
        /^\p{Ll}/u.test(word.text)
      ) {
        // The second half of the word the line above ends with, which is
        // read whole, without its hyphen unless that is its own.
        if (!isCompound(places.at(-1)!.word.text, word.text)) {
          spoken = spoken.slice(0, -1)
          places.at(-1)!.end = spoken.length
        }
      } else if (!opens) {
        const above = places.at(-1)?.word.text ?? ""
        spoken +=
          startsLine && JOINT.test(above) && /^[\p{Lu}\p{N}]/u.test(word.text)
            ? ""
            : " "
      } else if (spoken !== "") {
        spoken += lead
      }
      const at = spoken.length
      spoken += word.text
      places.push({ at, end: spoken.length, word, block, isName })
      cut = HYPHENATED.test(word.text)
    })
  }

  const cellsOf = (row: readonly Line[][], marks = reads.marks) =>
    row.map((cell) => wordsOf(cell, marks))

  /** A chart, a line for each label: the label, then its figures. */
  const sayChart = (index: number, table: Table) => {
    for (const row of table.rows) {
      const cells = cellsOf(row)
      cells.forEach((cell, column) => {
        cut = false
        run(cell, index, column === 0 ? "\n\n" : " ")
        const next = row[column + 1]
        const ends = cell.at(-1)?.word.text ?? ""
        if (!/[.!?:;,]$/.test(ends)) {
          spoken +=
            next === undefined ? "." : column === 0 && isValue(next) ? ":" : ","
        }
      })
    }
    cut = false
    before = { kind: "chart", last: "." }
  }

  /** A table's rows, each a line: every cell after the name of its column. */
  const sayTable = (index: number, table: Table) => {
    const names =
      // The mark of a note on a name is not said again with every cell.
      table.header && table.rows.length > 1
        ? cellsOf(table.rows[0]!, false)
        : null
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
          run(name, index, lead, true)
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
    if (block.alt !== undefined && reads.pictures) {
      // What a picture shows has no place of its own on the page.
      spoken += `${spoken === "" ? "" : "\n\n"}${block.alt}${CLOSED.test(block.alt) ? "" : "."}`
      before = { kind: "image", last: "." }
      cut = false
    }
    if (block.kind === "chart" && block.table !== undefined) {
      sayChart(index, block.table)
      return
    }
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
    // The mark of a note after a sentence leaves it ended.
    const last = words.findLast(({ word }) => word.raised !== true)
    before = { kind: block.kind, last: (last ?? words.at(-1)!).word.text }
  }

  // Blocks kept back while the sentence before them is still open.
  let waiting: number[] = []
  const isOpen = () =>
    before !== null && PROSE.has(before.kind) && !CLOSED.test(before.last)
  const sayWaiting = () => {
    for (const index of waiting) {
      say(index)
    }
    waiting = []
  }
  // A page that opens in the middle of a sentence has its head left out, and
  // one that ends in it, its foot: neither is said into a sentence.
  const opening = blocks.find(({ kind }) => PROSE.has(kind))
  const carriesOn = /^\p{Ll}/u.test(opening?.lines[0]?.words[0]?.text ?? "")
  blocks.forEach((block, index) => {
    if (
      !isRead(block.kind, reads) ||
      (RUNNING.has(block.kind) && before === null && carriesOn)
    ) {
      return
    }
    const open = isOpen()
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
  // A paragraph that goes on overleaf fills its last line.
  const ending = blocks.findLast(({ kind }) => PROSE.has(kind))
  const [last, wide] = [ending?.lines.at(-1), ending?.w ?? 0]
  const goesOn =
    ending !== undefined &&
    last !== undefined &&
    ending.lines.length > 1 &&
    last.x + last.w >= ending.x + wide * 0.85
  if (isOpen() && goesOn) {
    waiting = waiting.filter((index) => !RUNNING.has(blocks[index]!.kind))
  }
  sayWaiting()
  return { spoken, places }
}
