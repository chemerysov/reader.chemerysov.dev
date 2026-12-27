// Sentences and words of the text: for reading from where the reader points,
// and for cutting the text into what is spoken in one go.

const sentenceBreaks = new Intl.Segmenter(undefined, {
  granularity: "sentence",
})
const words = new Intl.Segmenter(undefined, { granularity: "word" })

/**
 * Whether a piece the segmenter cut is a word. Safari says that a figure,
 * "1930" or "12.50", is none.
 */
export const isWord = ({ segment, isWordLike }: Intl.SegmentData): boolean =>
  isWordLike === true || /\p{Nd}/u.test(segment)

export type Span = { start: number; end: number }

// The segmenter ends a sentence at every full stop that a capital follows.
// These endings are not ends of sentences: an initial or a letter of an
// abbreviation ("J. R. R.", "U.S."), and titles that a name follows.
const NEVER_ENDS =
  /(?:^|[\s.(["“‘'/-])(?:\p{L}|mr|mrs|ms|dr|prof|sr|jr|st|mt|vs|gen|col|sgt|capt|lt|rev|hon|cf|e\.g|i\.e)\.\s*$/iu
// Before a number, nor are these: "No. 5", "Fig. 2", "Jan. 5".
const NUMBERED =
  /(?:^|[\s(["“‘'/-])(?:no|nos|fig|eq|vol|pp?|ca|approx|ch|sec|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.\s*$/i

function continues(before: string, after: string): boolean {
  // A break with no space after Latin punctuation is inside a web address
  // or a number, and a small letter never opens a sentence.
  return (
    /[!-~]$/.test(before) ||
    /^["“‘'([]?\p{Ll}/u.test(after) ||
    NEVER_ENDS.test(before) ||
    (NUMBERED.test(before) && /^\d/.test(after))
  )
}

/**
 * The sentences of a line of text, without the space around them. The line
 * holds no line break: every line is at least a sentence of its own.
 */
export function sentencesOfLine(line: string, offset = 0): Span[] {
  const spans: Span[] = []
  let open: { start: number; text: string } | null = null
  const close = () => {
    if (open !== null) {
      const start =
        open.start + (open.text.length - open.text.trimStart().length)
      const end = open.start + open.text.trimEnd().length
      if (end > start) {
        spans.push({ start: offset + start, end: offset + end })
      }
    }
    open = null
  }
  for (const { segment, index } of sentenceBreaks.segment(line)) {
    if (open !== null && continues(open.text, segment)) {
      open.text += segment
    } else {
      close()
      open = { start: index, text: segment }
    }
  }
  close()
  return spans
}

/** The sentences of a stretch of text, line by line. */
export function sentencesOf(text: string, from = 0, to = text.length): Span[] {
  const spans: Span[] = []
  let start = from
  while (start < to) {
    const found = text.indexOf("\n", start)
    const end = found === -1 || found > to ? to : found
    spans.push(...sentencesOfLine(text.slice(start, end), start))
    start = end + 1
  }
  return spans
}

/**
 * The sentence at `offset`, without the space after it, or null where there
 * is nothing to read, as in the blank lines between paragraphs.
 */
export function sentenceAt(text: string, offset: number): Span | null {
  const start = text.lastIndexOf("\n", offset - 1) + 1
  const found = text.indexOf("\n", offset)
  const end = found === -1 ? text.length : found
  return (
    sentencesOfLine(text.slice(start, end), start).find(
      (span) => offset >= span.start && offset < span.end
    ) ?? null
  )
}

/**
 * The selection from `from` to `to` widened to whole words, so that no word
 * is read in part, or null when it holds no word.
 */
export function wholeWords(
  text: string,
  from: number,
  to: number
): Span | null {
  let start = -1
  let end = -1
  for (const segment of words.segment(text)) {
    const segmentEnd = segment.index + segment.segment.length
    if (segmentEnd <= from) {
      continue
    }
    if (segment.index >= to) {
      break
    }
    if (isWord(segment)) {
      if (start === -1) {
        start = segment.index
      }
      end = segmentEnd
    }
  }
  if (start === -1) {
    return null
  }
  // Punctuation right after the last word, such as its full stop, goes with
  // it, so that the reading ends as the sentence does.
  while (end < text.length && /[.,;:!?…"”’)\]]/.test(text[end] ?? "")) {
    end++
  }
  return { start, end }
}
