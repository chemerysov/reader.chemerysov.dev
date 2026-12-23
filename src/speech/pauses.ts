// The pauses Reader sets between the pieces of a reading, in seconds: within
// a sentence cut in two, between sentences, between lines and between
// paragraphs. The models' own silence at each end is cut before.
export const PAUSE = { within: 0.05, sentence: 0.22, line: 0.4, paragraph: 0.6 }

type Piece = { text: string; start: number }

// A piece that ends a sentence.
const ENDS = /[.!?…。！？]["”’)\]]*$/

/** The pause between two pieces, by what the text has between them. */
export function pauseBetween(text: string, before: Piece, piece: Piece) {
  const between = text.slice(before.start + before.text.length, piece.start)
  if (/\n\s*\n/.test(between)) {
    return PAUSE.paragraph
  }
  if (between.includes("\n")) {
    return PAUSE.line
  }
  return ENDS.test(before.text) ? PAUSE.sentence : PAUSE.within
}

/**
 * The pause between the last piece of one part of a reading and the first of
 * the next, as between two pages: a paragraph's, unless the sentence runs on.
 */
export function pauseAcross(before: string) {
  return ENDS.test(before) ? PAUSE.paragraph : PAUSE.within
}
