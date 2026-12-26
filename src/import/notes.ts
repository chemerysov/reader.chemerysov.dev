// Notes of a document: the mark in the text that points to one, and the note
// itself, which is set after what points to it as a quotation that opens with
// the same mark. What is shown knows it as a note by that (`src/lib/notes.ts`).

import { type Block, Inline } from "./markdown"
import { NOTE_MARK } from "./not-read"

/** A note's mark without its brackets, or null for what is none. */
export function labelOf(text: string): string | null {
  const mark = text.replace(/\s+/g, " ").trim()
  return NOTE_MARK.test(mark) ? mark.replace(/^[[(]|[\])]$/g, "") : null
}

/** The mark as it is written in the text. */
export const markOf = (label: string) => `[${label}]`

/** A note, under its mark. */
export function noted(label: string, blocks: Block[]): Block {
  const mark = new Inline()
  mark.add(markOf(label))
  const said = mark.write()
  const [first, ...rest] = blocks
  if (first?.kind !== "paragraph") {
    return {
      kind: "quote",
      blocks: [{ kind: "paragraph", text: said }, ...blocks],
    }
  }
  // It may open with its own number.
  const own = new RegExp(
    `^\\\\?[[(]?${label.replace(/[^\p{L}\p{N}]/gu, "\\\\?\\$&")}\\\\?[\\]).:]${/\p{L}/u.test(label) ? "+" : "*"}\\s+`,
    "iu"
  )
  const text = `${said} ${first.text.replace(own, "")}`
  return { kind: "quote", blocks: [{ kind: "paragraph", text }, ...rest] }
}
