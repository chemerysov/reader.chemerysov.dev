// How a table is read aloud, whatever it came from: whether its first row
// names its columns, and what is put between its cells so that a row is
// heard as cells and not as one run of words.

// A figure: an amount, a share, a count, with at most a short unit.
export const FIGURE = /^[^\p{L}]*\d[^\p{L}]*\p{L}{0,3}[^\p{L}]*$/u
// A year or a part of one, which names a column of figures.
export const PERIOD =
  /^(?:FY|H[12]|Q[1-4])?\s?['’]?(?:19|20)\d\d[A-Za-z]?(?![\d.,])/
// The unit of a column of figures: £m, $000, %.
export const UNIT = /^(?:[£$€¥]\s?(?:000|m|bn|k)|%)$/i
// A word with a letter or a figure in it, which a voice can say.
export const SAID = /[\p{L}\p{N}]/u
// A cell of more words than this, or of more than a clause, ends as a
// sentence does.
const SHORT_CELL = 6

const wordsOf = (cell: string) =>
  cell.trim() === "" ? [] : cell.trim().split(/\s+/)

/** Whether a cell holds a figure and little else. */
export const isFigure = (cell: string) =>
  wordsOf(cell).length <= 3 && FIGURE.test(cell.trim())

const median = (values: number[]) =>
  // oxlint-disable-next-line unicorn/no-array-sort -- A copy is sorted.
  [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)] ?? 0

/** Whether a cell names a stretch of time or a unit, over figures. */
const names = (cell: string) =>
  PERIOD.test(cell.trim()) || UNIT.test(cell.trim())

/** Whether a row is set in capitals throughout. */
const capitals = (row: readonly string[]) => {
  const text = row.join(" ")
  return /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text)
}

const count = (row: readonly string[]) =>
  row.reduce((sum, cell) => sum + wordsOf(cell).length, 0)

/**
 * Whether the first row of a table names the columns under it, given the
 * text of every cell. Two columns are never named: they are read as a name
 * and what is said of it.
 */
export function isHeaded(rows: readonly (readonly string[])[]): boolean {
  const [first, ...rest] = rows
  if (first === undefined || rest.length === 0 || first.length < 3) {
    return false
  }
  const filled = first.filter((cell) => cell.trim() !== "").length
  if (
    filled < Math.max(2, Math.ceil(first.length * 0.6)) ||
    first.some((cell) => wordsOf(cell).length > 8)
  ) {
    return false
  }
  let named = false
  for (let column = 0; column < first.length; column++) {
    const below = rest
      .map((row) => row[column] ?? "")
      .filter((cell) => cell.trim() !== "")
    const figures = below.filter(isFigure).length > below.length / 2
    const top = first[column] ?? ""
    if (!figures || top.trim() === "") {
      continue
    }
    if (
      isFigure(top) &&
      (!names(top) || below.filter(names).length > below.length / 2)
    ) {
      // A figure over figures: the first row is one of them.
      return false
    }
    named = true
  }
  if (named) {
    return true
  }
  // With no column of figures to tell by: names are set in capitals over
  // rows that are not, or are much shorter than the rows under them.
  return (
    (capitals(first) && !rest.every(capitals)) ||
    count(first) <= median(rest.map(count)) * 0.6
  )
}

/** What follows the name of a column, before what is said under it. */
export const afterName = (name: string) =>
  /[:.?!]$/.test(name.trim()) ? "" : ":"

/**
 * What follows a cell: the end of a sentence after the last of its row and
 * after a long one, else a lighter stop. Of two columns without names, the
 * first names what the second says.
 */
export function afterCell(
  cell: string,
  { last, named, columns }: { last: boolean; named: boolean; columns: number }
): string {
  const words = wordsOf(cell)
  const ends = words.at(-1) ?? ""
  if (last) {
    return /[.!?…:;]$/.test(ends) ? "" : "."
  }
  if (/[.!?…:;,]$/.test(ends)) {
    return ""
  }
  if (!named && columns === 2) {
    return ":"
  }
  const whole =
    words.length > SHORT_CELL ||
    words.slice(0, -1).some((word) => /[.;:!?]$/.test(word))
  return whole ? "." : named ? ";" : ","
}
