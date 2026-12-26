// The rows and columns of a table, from where its words stand: columns from
// the white that runs down between them, rows from the white that runs
// across, deeper than the white between the lines of a cell. No drawn rule
// is needed, and none is looked at.

import { sorted } from "@/lib/sorted"
import {
  FIGURE,
  isFigure as holdsFigure,
  isHeaded as namesColumns,
  PERIOD,
  UNIT,
} from "@/lib/tables"

import {
  boxOf,
  freeOf,
  guttersOf,
  type Interval,
  leading,
  linesOf,
  median,
  ranked,
} from "./lines"
import type { Line, Table, Word } from "./types"

/** The white between two columns is this share of the letters' size, or more. */
export const GUTTER = 0.55
// A cell of more lines than this is a column of running text.
const LONGEST_CELL = 12
// The mark that opens an item of a list.
const ITEM = /^(?:\(?(?:\d{1,3}|[a-z]|[ivxlc]{1,5})[.)]|[•◦▪■●○‣·*–—-])$/i
// The number of a section: 2.1, 3.4.2.
const NUMBERED = /^\d+(?:\.\d+)+\.?(?:\s\d+(?:\.\d+)+\.?)*$/

const textOf = (cell: readonly Line[]) =>
  cell.map((line) => line.words.map((word) => word.text).join(" ")).join(" ")

const countOf = (cell: readonly Line[]) =>
  cell.reduce((sum, line) => sum + line.words.length, 0)

const isFigure = (cell: readonly Line[]) => holdsFigure(textOf(cell))

const isHeaded = (rows: readonly Line[][][]) =>
  namesColumns(rows.map((row) => row.map(textOf)))

/** The fonts of a row's words, beyond its first cell. */
const fontsOf = (row: readonly Line[][]) =>
  row
    .slice(1)
    .flatMap((cell) =>
      cell.flatMap((line) =>
        line.words.flatMap((word) =>
          word.raised === true ? [] : [word.font ?? ""]
        )
      )
    )

/**
 * Whether the first row alone is set in a font of its own, beyond the first
 * column, which may be set like it.
 */
function isSetApart(rows: readonly Line[][][]): boolean {
  const [first, ...rest] = rows
  if (first === undefined || first.length < 3 || rest.length === 0) {
    return false
  }
  const names = new Set(fontsOf(first))
  const [name = ""] = names
  const others = rest.flatMap(fontsOf)
  return (
    names.size === 1 &&
    name !== "" &&
    others.filter((font) => font === name).length < others.length * 0.2
  )
}

const filledIn = (row: readonly Line[][]) =>
  row.reduce((count, cell) => count + (cell.length > 0 ? 1 : 0), 0)

/**
 * The white that runs down between two columns: free in all of the lines
 * but a few, since the names over a column are often wider than what stands
 * under them.
 */
function guttersIn(lines: readonly Line[], size: number): Interval[] {
  const extent = boxOf(lines)
  const allowed =
    lines.length < 5 ? 0 : Math.max(1, Math.floor(lines.length * 0.12))
  // How many lines have a word over each stretch from one edge to the next.
  const edges = sorted(
    lines.flatMap((line) =>
      freeOf(line.words, extent.x, extent.x + extent.w).flatMap(
        ([from, to]) => [
          { at: from, opens: true },
          { at: to, opens: false },
        ]
      )
    ),
    (a, b) => a.at - b.at || Number(a.opens) - Number(b.opens)
  )
  const free: Interval[] = []
  let open = 0
  let since: number | null = null
  for (const edge of edges) {
    open += edge.opens ? 1 : -1
    const enough = open >= lines.length - allowed
    if (enough && since === null) {
      since = edge.at
    } else if (!enough && since !== null) {
      if (edge.at > since) {
        free.push([since, edge.at])
      }
      since = null
    }
  }
  return guttersOf(lines, free, size * GUTTER)
}

/**
 * Where one column ends and the next begins. The white between two columns
 * belongs to the one whose words keep to its far edge, as figures keep to
 * the right: a name over them may reach into it.
 */
function boundsOf(
  lines: readonly Line[],
  gutters: readonly Interval[],
  size: number
): number[] {
  const middles = gutters.map(([from, to]) => (from + to) / 2)
  const roughly = (word: Word) => {
    const middle = word.x + word.w / 2
    return middles.filter((at) => at < middle).length
  }
  const lefts: number[][] = gutters.map(() => [])
  const rights: number[][] = gutters.map(() => [])
  lefts.push([])
  rights.push([])
  for (const line of lines) {
    const seen = new Set<number>()
    for (const word of line.words) {
      const column = roughly(word)
      if (!seen.has(column)) {
        seen.add(column)
        lefts[column]!.push(word.x)
      }
    }
    seen.clear()
    for (let index = line.words.length - 1; index >= 0; index--) {
      const word = line.words[index]!
      const column = roughly(word)
      if (!seen.has(column)) {
        seen.add(column)
        rights[column]!.push(word.x + word.w)
      }
    }
  }
  // Most of a column's words keep to one edge; a name over the next column may
  // reach in from beside it. Figures of one width keep to both, and are told
  // by the edge they keep to more closely.
  const strayOf = (edges: number[]): [most: number, all: number] | null => {
    const edge = median(edges)
    const strays = edges.map((each) => Math.abs(each - edge))
    return strays.filter((stray) => stray <= size * 0.3).length >=
      edges.length * 0.7
      ? [ranked(strays, 0.7), Math.max(...strays)]
      : null
  }
  const sides = lefts.map((edges, column) => {
    const left = strayOf(edges)
    const right = strayOf(rights[column]!)
    if (left === null || right === null) {
      return left !== null ? "left" : right !== null ? "right" : null
    }
    const most = left[0] - right[0]
    const nearer = Math.abs(most) > size * 0.02 ? most : left[1] - right[1]
    return nearer > 0 ? "right" : "left"
  })
  const toLeft = sides.map((side) => side === "left")
  const toRight = sides.map((side) => side === "right")
  return gutters.map(([from, to], index) =>
    toRight[index + 1]! && !toLeft[index]!
      ? from
      : toLeft[index]! && !toRight[index + 1]!
        ? to
        : (from + to) / 2
  )
}

/**
 * The lines of each row. Where the white between some lines is deeper than
 * between others, the deeper white sets the rows apart; where all of it is
 * alike, every line is a row, but for a line that only carries on a cell of
 * the row above.
 */
function rowsOf(
  lines: readonly Line[],
  columnOf: (word: Word) => number,
  columns: number,
  size: number
): { rows: Line[][]; spaced: boolean } {
  // The white over each line but the first, free in every column.
  let bottom = lines[0]!.y + lines[0]!.h
  const gaps = lines.slice(1).map((line) => {
    const gap = line.y - bottom
    bottom = Math.max(bottom, line.y + line.h)
    return gap
  })
  // Between the lines of a cell. Lines of two columns that do not stand side
  // by side leave less white than either column has, so each is asked.
  const inCells = Array.from({ length: columns }, (_, column) => {
    const own = linesOf(
      lines
        .flatMap((line) => line.words)
        .filter((word) => columnOf(word) === column)
    )
    return own.length < 2 ? Infinity : leading(own)
  })
  const closest = Math.min(...inCells)
  const least = Math.max(
    0,
    Math.min(...gaps),
    // Not of a column of short cells, whose white is that between rows.
    ...inCells.filter((gap) => gap <= Math.max(closest * 2.5, size * 0.6))
  )
  const deep = least + Math.max(size * 0.3, least * 0.6)
  const spaced = gaps.some((gap) => gap > deep)
  const within = (line: Line) => new Set(line.words.map(columnOf))
  const carriesOn = (row: readonly Line[], line: Line): boolean => {
    const first = within(row[0]!)
    const now = within(line)
    const opens = line.words.find((word) => columnOf(word) === 0)?.text ?? ""
    if (!now.has(0)) {
      // The rest of a cell further along the row.
      return now.size < first.size && now.size * 2 <= columns
    }
    // The rest of the row's own name, which runs over two lines.
    return (
      /^\p{Ll}/u.test(opens) &&
      first.has(0) &&
      (now.size === 1 || row.every((each) => within(each).size === 1))
    )
  }
  // Lines kept together by the white around them are the lines of one row
  // where cells run over several lines, but rows of their own where each
  // carries its figures, as the lines of an account do.
  const amounts = (line: Line) => {
    const beyond = line.words.filter((word) => columnOf(word) > 0)
    const figures = beyond.filter(
      ({ text }) => FIGURE.test(text) && !PERIOD.test(text) && !UNIT.test(text)
    )
    return figures.length > 0 && figures.length * 2 >= beyond.length
  }
  const grouped = lines.filter(
    (_, index) => gaps[index - 1]! <= deep || gaps[index]! <= deep
  )
  const byLine =
    !spaced || grouped.filter(amounts).length >= grouped.length * 0.7
  const rows: Line[][] = []
  // The names of the columns may take several lines: those above the first
  // line of amounts that say something of a column beyond the first.
  let naming = lines.some(amounts)
  lines.forEach((line, index) => {
    const row = rows.at(-1)
    const close = !spaced || gaps[index - 1]! <= deep
    naming &&=
      !amounts(line) && (index === 0 || [...within(line)].some((at) => at > 0))
    if (
      row !== undefined &&
      close &&
      (!byLine || (naming && rows.length === 1) || carriesOn(row, line))
    ) {
      row.push(line)
    } else {
      rows.push([line])
    }
  })
  return { rows, spaced: spaced && !byLine }
}

/** Whether rows and columns found by geometry alone are a table. */
function looksLikeOne(
  rows: readonly Line[][][],
  columns: number,
  spaced: boolean
): boolean {
  const cells = rows.flat().filter((cell) => cell.length > 0)
  if (rows.length < 2 || cells.length === 0) {
    return false
  }
  const firsts = rows.map((row) => row[0] ?? [])
  // Lists set side by side, as the contents of a chapter are, have the same
  // columns over again: a number, a title, a number, a title.
  const kinds = Array.from({ length: columns }, (_, column) => {
    const filled = rows
      .map((row) => row[column] ?? [])
      .filter((cell) => cell.length > 0)
    const figures = filled.filter(
      (cell) => isFigure(cell) || NUMBERED.test(textOf(cell))
    )
    return figures.length >= filled.length * 0.7 ? "f" : "t"
  }).join("")
  if (/^((?=.*f)(?=.*t).{2,})\1+$/.test(kinds)) {
    return false
  }
  if (
    firsts.every((cell) =>
      cell.every((line) => line.words.every((word) => ITEM.test(word.text)))
    )
  ) {
    // A list, its marks in a column of their own.
    return false
  }
  if (spaced) {
    if (cells.some((cell) => cell.length > LONGEST_CELL)) {
      return false
    }
    const short = (cell: readonly Line[]) =>
      cell.length <= 2 && countOf(cell) <= 8
    if (columns === 2) {
      // Two columns are a table when the first one names the rows.
      return rows.length >= 3 && firsts.every(short)
    }
    // Rows of long cells are a table when their columns or their rows are
    // named; else they are columns of text that happen to break together.
    return (
      (rows.length >= 3 || isHeaded(rows)) &&
      (cells.every((cell) => cell.length <= 3) ||
        firsts.every(short) ||
        rows[0]!.every(short))
    )
  }
  const words = cells.reduce((sum, cell) => sum + countOf(cell), 0)
  if (rows.length < 3 || words / cells.length > 6) {
    return false
  }
  // Lines that go on from one to the next down a column are running text, as
  // on cards set side by side.
  let followed = 0
  let carried = 0
  for (let column = 0; column < columns; column++) {
    for (let row = 1; row < rows.length; row++) {
      const [above, cell] = [rows[row - 1]![column]!, rows[row]![column]!]
      if (countOf(above) >= 2 && countOf(cell) > 0) {
        followed++
        carried +=
          /^\p{Ll}/u.test(textOf(cell)) && !/[.!?:;]$/.test(textOf(above))
            ? 1
            : 0
      }
    }
  }
  if (carried >= 3 && carried > followed * 0.35) {
    return false
  }
  // Columns of running text fill their width line after line; the cells of
  // a table do not.
  let flush = 0
  for (let column = 0; column < columns; column++) {
    const widths = rows
      .map((row) => row[column] ?? [])
      .filter((cell) => cell.length > 0)
      .map((cell) => boxOf(cell).w)
    const widest = Math.max(...widths)
    if (
      widths.length >= 6 &&
      widths.filter((width) => width >= widest * 0.9).length >
        widths.length * 0.6
    ) {
      flush++
    }
  }
  if (flush >= 2) {
    return false
  }
  if (columns >= 3) {
    return cells.length >= columns * rows.length * 0.6
  }
  // Two columns: names and their figures.
  const seconds = rows.map((row) => row[1] ?? [])
  const figures = (column: readonly Line[][]) =>
    column.filter(isFigure).length / rows.length
  return figures(seconds) >= 0.7 && figures(firsts) <= 0.3
}

export type FoundTable = {
  table: Table
  /** The lines it is made of: from this one, up to this one. */
  from: number
  to: number
  /** The white between its columns. */
  gutters: Interval[]
}

/**
 * The table that a stretch of lines is, or null when it is none. Lines at
 * its top and bottom that are no part of it, such as a heading above or a
 * note below, are left out of it. `sure` says that something else has told
 * that a table is there, as the layout model does.
 */
export function tableOf(
  lines: readonly Line[],
  sure: boolean
): FoundTable | null {
  let from = 0
  let to = lines.length
  for (let pass = 0; pass < 6; pass++) {
    const band = lines.slice(from, to)
    if (band.length < 2) {
      return null
    }
    const size = median(band.flatMap((line) => line.words.map((w) => w.size)))
    const gutters = guttersIn(band, size)
    if (gutters.length === 0) {
      // A line across all of its columns, as a title is, may open it.
      if (pass < 2 && band.length > 2) {
        from++
        continue
      }
      return null
    }
    const columns = gutters.length + 1
    const bounds = boundsOf(band, gutters, size)
    const columnOf = (word: Word) => {
      const middle = word.x + word.w / 2
      return bounds.filter((at) => at < middle).length
    }
    const { rows, spaced } = rowsOf(band, columnOf, columns, size)
    // A row that runs across columns as one stretch of words, as a title
    // does, or in letters of another size, is not a row of the table.
    const across = (row: readonly Line[]) => {
      const other =
        Math.abs(
          median(row.flatMap((line) => line.words.map((w) => w.size))) - size
        ) >
        size * 0.12
      const oneStretch = row.every((line) =>
        line.words.every(
          (word, index) =>
            index === 0 ||
            word.x - (line.words[index - 1]!.x + line.words[index - 1]!.w) <
              size * GUTTER
        )
      )
      return (
        (other || oneStretch) &&
        row.some((line) => new Set(line.words.map(columnOf)).size > 1)
      )
    }
    const cells = rows.map((row) => {
      const words = row.flatMap((line) => line.words)
      return Array.from({ length: columns }, (_, column) =>
        linesOf(words.filter((word) => columnOf(word) === column))
      )
    })
    const apart = (index: number) =>
      filledIn(cells[index]!) < 2 || across(rows[index]!)
    let head = 0
    while (head < rows.length && apart(head)) {
      head++
    }
    let tail = rows.length
    while (tail > head && apart(tail - 1)) {
      tail--
    }
    if (head > 0 || tail < rows.length) {
      to = from + rows.slice(0, tail).flat().length
      from += rows.slice(0, head).flat().length
      continue
    }
    if (cells.length < 2 || (!sure && !looksLikeOne(cells, columns, spaced))) {
      return null
    }
    return {
      table: { rows: cells, header: isHeaded(cells) || isSetApart(cells) },
      from,
      to,
      gutters,
    }
  }
  return null
}
