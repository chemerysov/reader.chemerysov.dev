// What is shown of a text but not said: the numbers that point to a note or
// a source, and what stands in brackets. The text keeps its length, with
// spaces where something is left out, so that every place in it stays where
// it was.

export type Skips = {
  /** The numbers that point to a note or a source: [1], a raised 1. */
  marks: boolean
  /** What stands in round brackets, ( ). */
  parentheses: boolean
  /** What stands in square brackets, [ ]. */
  brackets: boolean
}

export const NO_SKIPS: Skips = {
  marks: false,
  parentheses: false,
  brackets: false,
}

// Each finds a mark as its second group, after what it stands against.
const MARKS = [
  // In square brackets: [1], [2, 3], [4–6], [a], [*], [note 2], [^1].
  /()\[\s*(?:\^[^\]\s]+|\d{1,4}[a-z]?(?:\s*[-–—,;]\s*\d{1,4}[a-z]?)*|[a-z]|[*†‡§¶#]{1,3}|(?:note|nb)\s*\d+|citation needed)\s*\]/giu,
  // Raised figures after a word or the end of a clause, not after a unit of
  // one or two letters, as in m².
  /(\p{L}{3}|[.,;:!?"”’»)\]])([⁰¹²³⁴⁵⁶⁷⁸⁹]+(?:[⁻,][⁰¹²³⁴⁵⁶⁷⁸⁹]+)*)/gu,
  // Daggers after a word.
  /([\p{L}.,;:!?"”’»)])([†‡]+)/gu,
  // A figure set against the end of a clause, as a raised one is once the
  // text is copied: "as found.3 Then".
  /(\p{L}{2}[.,;:!?]["”’»)]?|\p{L}{2}["”’»)])(\d{1,3})(?=\s|$)/gu,
]
// Before a figure these are no end of a clause: "No.5", "Fig.3".
const NUMBERED =
  /(?:^|[^\p{L}])(?:no|nos|fig|figs|eq|vol|pp?|ch|sec|art|para|cl|app|tab|nr)\.$/iu
// What stands in brackets, with one pair inside it at most, on one line.
const PARENTHESES = /\((?:[^()\n]|\([^()\n]*\)){0,400}\)/g
const BRACKETS = /\[(?:[^[\]\n]|\[[^[\]\n]*\]){0,400}\]/g

/**
 * Sets a mark apart from the words around it, in as many letters: "city[1]
 * and" becomes "city 1, and".
 */
function setApart(units: string[], from: number, to: number) {
  if (units[from] === "[") {
    units[from] = " "
    units[to - 1] = /^[\n\p{Pe}.,;:!?]?$/u.test(units[to] ?? "") ? " " : ","
  } else if (units[from - 1] === "." && /\d/.test(units[from] ?? "")) {
    // "found.3" would be said as a figure with a point in it.
    units[from - 1] = ","
  }
}

/**
 * The text with what is not said blanked out, and marks that are said set
 * apart from the word before them. A bracket right after a
 * letter or a figure is part of a name, as in "f(x)" or "Article 16(c)", and
 * stays.
 */
export function silenced(text: string, skips: Skips): string {
  const blank: [from: number, to: number][] = []
  const marks: [from: number, to: number][] = []
  for (const pattern of MARKS) {
    for (const match of text.matchAll(pattern)) {
      const before = match[1] ?? ""
      const from = match.index + before.length
      if (before.endsWith(".") && NUMBERED.test(text.slice(0, from))) {
        continue
      }
      marks.push([from, match.index + match[0].length])
    }
  }
  for (const pattern of [
    ...(skips.parentheses ? [PARENTHESES] : []),
    ...(skips.brackets ? [BRACKETS] : []),
  ]) {
    for (const match of text.matchAll(pattern)) {
      if (!/[\p{L}\p{N}]/u.test(text[match.index - 1] ?? "")) {
        blank.push([match.index, match.index + match[0].length])
      }
    }
  }
  if (blank.length === 0 && marks.length === 0) {
    return text
  }
  // Places count UTF-16 units, as the text's own do.
  const units = text.split("")
  if (skips.marks) {
    blank.push(...marks)
  } else {
    for (const [from, to] of marks) {
      setApart(units, from, to)
    }
  }
  for (const [from, to] of blank) {
    units.fill(" ", from, to)
  }
  return units.join("")
}
