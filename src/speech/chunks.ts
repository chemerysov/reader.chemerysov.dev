// Cuts the text into the pieces spoken in one go: its sentences, and the
// parts of a sentence too long for a model to take whole.

import { sentencesOf, type Span } from "@/lib/segments"

import { languageOfSentence } from "./detect"
import type { Language } from "./languages"
import { NO_SKIPS, silenced, type Skips } from "./skips"

/** A piece of the text, where it starts in it, and the language it is in. */
export type Chunk = {
  text: string
  start: number
  language: Language
  /** Whether its sentence goes on in the next piece. */
  runsOn: boolean
}

// The models take a few hundred sounds at once, and speak best well under
// that. A sound is about a letter, except in scripts where a character is a
// syllable or a word.
const MAX_LENGTH = 300
const MAX_LENGTH_DENSE = 60
const DENSE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

export function maxLength(text: string): number {
  return DENSE.test(text) ? MAX_LENGTH_DENSE : MAX_LENGTH
}

const CLAUSE_BREAK = /[,;:)\]—–，、；：]\s?/g

// Prefers the last clause break in the second half of the allowed length,
// then the last whitespace, and cuts mid-word only when there is neither.
function breakIndex(text: string, limit: number): number {
  const head = text.slice(0, limit + 1)
  let clauseEnd = -1
  for (const match of head.matchAll(CLAUSE_BREAK)) {
    const end = match.index + match[0].length
    if (end <= limit) {
      clauseEnd = end
    }
  }
  if (clauseEnd >= limit / 2) {
    return clauseEnd
  }
  const lastSpace = head.search(/\s\S*$/)
  if (lastSpace > 0) {
    return lastSpace
  }
  return limit
}

/**
 * The parts of a stretch of text that is too long to speak in one pass, cut
 * at natural breaks; a stretch short enough comes back whole.
 */
export function splitLong(
  text: string,
  span: Span,
  limit = maxLength(text.slice(span.start, span.end))
): Span[] {
  const parts: Span[] = []
  let { start } = span
  const trimmed = (from: number, to: number) => {
    const piece = text.slice(from, to)
    const lead = piece.length - piece.trimStart().length
    const end = from + piece.trimEnd().length
    if (end > from + lead) {
      parts.push({ start: from + lead, end })
    }
  }
  while (span.end - start > limit) {
    const end = start + breakIndex(text.slice(start, span.end), limit)
    trimmed(start, end)
    start = end
    // The space after a cut belongs to neither part.
    while (start < span.end && /\s/.test(text[start]!)) {
      start++
    }
  }
  trimmed(start, span.end)
  return parts
}

/**
 * The chunks of the text from `from` to `to`, sentence by sentence, each
 * marked with its language, given the language of the text as a whole. What
 * `skips` leaves out is blank in them.
 */
export function chunksOf(
  text: string,
  language: Language,
  from = 0,
  to = text.length,
  skips: Skips = NO_SKIPS
): Chunk[] {
  const said = silenced(text, skips)
  return (
    sentencesOf(text, from, to)
      .flatMap((sentence) =>
        splitLong(text, sentence).map(({ start, end }, i, parts) => ({
          start,
          end,
          runsOn: i < parts.length - 1,
        }))
      )
      .map(({ start, end, runsOn }) => {
        const piece = said.slice(start, end)
        return {
          text: piece,
          start,
          language: languageOfSentence(piece, language),
          runsOn,
        }
      })
      // A piece with nothing to say, such as a line of dashes, is left out.
      .filter((chunk) => /[\p{L}\p{N}]/u.test(chunk.text))
  )
}
