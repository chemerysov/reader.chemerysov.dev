// The text of a page as it is read aloud, and where each of its words is on
// the page.

import type { Block, Kind, Reads, Word } from "./types"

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
const PROSE = new Set<Kind>(["text", "abstract", "reference_content"])
// A word that ends its sentence, or at least its clause.
const CLOSED = /[.!?:;…。！？]["”’»)\]]*$/
// A word cut in two by the end of its line.
const HYPHENATED = /\p{L}{2,}[-\u00AD\u2010]$/u
// Dots that lead the eye across a table of contents, and rules.
const LEADER = /^[.·•_\-–—=]{3,}$/

/** The words of a block that are read, each with whether it opens a line. */
const wordsOf = (block: Block) =>
  block.lines.flatMap((line, row) =>
    line.words
      .filter((word) => word.raised !== true && !LEADER.test(word.text))
      .map((word, column) => ({ word, startsLine: column === 0 && row > 0 }))
  )

/**
 * The spoken text of a page's blocks: the words of each block that is read,
 * its lines run together and a word cut at the end of a line made whole,
 * the blocks set apart as paragraphs. A caption, a table or a footnote that
 * stands in the middle of a sentence, between the two columns it runs
 * across, is read once the sentence has ended.
 */
export function pageText(blocks: readonly Block[], reads: Reads): PageText {
  let spoken = ""
  const places: Placed[] = []
  let before: { kind: Kind; last: string } | null = null
  // The last word placed ends its line with a hyphen.
  let cut = false

  const say = (index: number) => {
    const block = blocks[index]!
    const words = wordsOf(block)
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
    words.forEach(({ word, startsLine }, position) => {
      const opens = position === 0
      if (cut && (startsLine || opens) && /^\p{Ll}/u.test(word.text)) {
        // The second half of the word the line above ends with, which is
        // read whole, without its hyphen.
        spoken = spoken.slice(0, -1)
        places.at(-1)!.end = spoken.length
      } else if (!opens) {
        spoken += " "
      } else if (spoken !== "") {
        spoken += runsOn ? " " : "\n\n"
      }
      const at = spoken.length
      spoken += word.text
      places.push({ at, end: spoken.length, word, block: index })
      cut = HYPHENATED.test(word.text)
    })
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
      if (open && block.kind !== "paragraph_title") {
        waiting.push(index)
      } else {
        sayWaiting()
        say(index)
      }
      return
    }
    const first = wordsOf(block)[0]?.word.text ?? ""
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
