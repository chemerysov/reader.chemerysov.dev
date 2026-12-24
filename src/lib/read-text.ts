import { baseOf, pageOf } from "@/pdf/types"

import { sentenceAt, type Span, wholeWords } from "./segments"

/**
 * A text as it is read: where it ends, and its sentences and words. Its runs
 * are found again on the page whenever this changes.
 */
export type ReadText = {
  end: number
  /** The sentence at a place, or null where there is nothing to read. */
  sentenceAt: (offset: number) => Span | null
  /** A stretch widened to whole words, or null when it holds none. */
  wholeWords: (from: number, to: number) => Span | null
}

/** A text that is one string, read from its start to its end. */
export const plainText = (spoken: string): ReadText => ({
  end: spoken.length,
  sentenceAt: (offset) => sentenceAt(spoken, offset),
  wholeWords: (from, to) => wholeWords(spoken, from, to),
})

const shifted = (part: number, span: Span) => ({
  start: span.start + baseOf(part),
  end: span.end + baseOf(part),
})

/**
 * A text in parts, as the pages of a PDF and the sections of a book are:
 * every place is its part's base and a place in that part's text. `spokenOf`
 * gives a part's text, if it is at hand.
 */
export function partedText(
  end: number,
  spokenOf: (part: number) => string | undefined
): ReadText {
  return {
    end,
    sentenceAt(offset) {
      const part = pageOf(offset)
      const spoken = spokenOf(part)
      const found =
        spoken === undefined ? null : sentenceAt(spoken, offset - baseOf(part))
      return found === null ? null : shifted(part, found)
    },
    wholeWords(from, to) {
      const first = pageOf(from)
      // A selection that ends at the very top of a part ends on the one
      // before it.
      const last = pageOf(Math.max(from, to - 1))
      const start = spokenOf(first)
      const closes = spokenOf(last)
      if (start === undefined || closes === undefined) {
        return null
      }
      if (first === last) {
        const found = wholeWords(
          start,
          from - baseOf(first),
          to - baseOf(first)
        )
        return found === null ? null : shifted(first, found)
      }
      const opening = wholeWords(start, from - baseOf(first), start.length)
      const closing = wholeWords(closes, 0, to - baseOf(last))
      return opening === null || closing === null
        ? null
        : {
            start: opening.start + baseOf(first),
            end: closing.end + baseOf(last),
          }
    },
  }
}
