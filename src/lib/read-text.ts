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
