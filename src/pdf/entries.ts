// What stands apart at the edge of its line, as the date and the place of an
// entry do in a CV: at the right end of the entry's first line, or before it
// in a margin of their own. Taken down the page they would look like a column
// of text, and each belongs to its own line.

import { boxOf, type Interval, median } from "./lines"
import type { Block, Line, Word } from "./types"

/** The dot that opens an item of a list, by itself as a word. */
const DOT = /^[•◦▪■●○‣\uE000-\uF8FF]$/
/** The mark that opens an item of a list: a dot, a dash, a number. */
export const ITEM =
  /^(?:\(?(?:\d{1,3}|[a-z]|[ivxlc]{1,5})[.)]|[•◦▪■●○‣·*–—\uE000-\uF8FF-])$/i
const CLOSED = /[.!?:;…。！？]["”’»)\]]*$/
// The number of a line or a page says nothing by itself; a year does.
const BARE = /^(?!(?:1[5-9]|20)\d\d$)[\d.,()]+$/
const SAYS = /[\p{L}\p{N}]/u

// White this wide sets an entry apart, in shares of the size of the letters.
const APART = 1.1
// An entry has no more words than this, and takes no more of the width.
const WORDS = 6
const SHARE = 0.25
// Entries one line after another: a date, a place. More are a column, unless
// there are dates among them.
const RUN = 3
const DATED = 0.4

export type Entry = {
  words: Word[]
  /** Whether it stands before its line or after it. */
  side: "before" | "after"
  /** The word of its line that it stands next to. */
  beside: Word
}

const textOf = (words: readonly Word[]) =>
  words.map((word) => word.text).join(" ")

/** Where words of one line begin, and where they end. */
const begins = (words: readonly Word[]) => words[0]!.x
const ends = (words: readonly Word[]) => words.at(-1)!.x + words.at(-1)!.w
const widthOf = (words: readonly Word[]) => ends(words) - begins(words)

/** Whether a line opens an item of a list, by a dot that nothing else has. */
export const opensItem = (line: Line, above: Line | undefined): boolean => {
  const first = line.words[0]?.text ?? ""
  // An initial opens many a line of names.
  if (line.words.length < 2 || !ITEM.test(first) || /^\p{Lu}\.$/u.test(first)) {
    return false
  }
  // A dash or a number may open a line in the middle of a sentence.
  return (
    DOT.test(first) ||
    above === undefined ||
    CLOSED.test(above.words.at(-1)!.text) ||
    ITEM.test(above.words[0]!.text)
  )
}

/** A line, and what stands apart at one end of it. */
type Split = {
  row: number
  own: Word[]
  rest: Word[]
  /** What of the rest it stands next to, up to the next wide white. */
  next: Word[]
  /** The line is in many pieces, as a row of a table or of columns is. */
  cut: boolean
}

/** The wide stretches of white in a line, by the word after each. */
function breaksOf(line: Line, em: number): number[] {
  return line.words.flatMap((word, index) => {
    const before = line.words[index - 1]
    return before !== undefined &&
      word.x - (before.x + before.w) >= em * APART &&
      // Not the white after the dot of an item.
      !(index === 1 && ITEM.test(before.text))
      ? [index]
      : []
  })
}

/** Those of the values that lie closest together, by where they are. */
function sharing(values: readonly number[], within: number): Set<number> {
  let best: number[] = []
  for (const value of values) {
    const near = values.flatMap((other, index) =>
      Math.abs(other - value) <= within ? [index] : []
    )
    if (near.length > best.length) {
      best = near
    }
  }
  return new Set(best)
}

/** The entries at one side of the rows, or none where they are no entries. */
function atSide(
  rows: readonly Line[],
  em: number,
  side: Entry["side"],
  taken: ReadonlySet<number>
): Split[] {
  const extent = boxOf(rows)
  const splits: Split[] = []
  rows.forEach((row, index) => {
    const breaks = breaksOf(row, em)
    const at = side === "after" ? breaks.at(-1) : breaks[0]
    if (at === undefined || taken.has(index)) {
      return
    }
    const cut = breaks.length > 2
    const [left, right] = [row.words.slice(0, at), row.words.slice(at)]
    splits.push(
      side === "after"
        ? {
            row: index,
            own: right,
            rest: left,
            next: row.words.slice(breaks.at(-2) ?? 0, at),
            cut,
          }
        : {
            row: index,
            own: left,
            rest: right,
            next: row.words.slice(at, breaks[1]),
            cut,
          }
    )
  })
  const isShort = ({ own, cut }: Split) =>
    !cut && own.length <= WORDS && widthOf(own) <= extent.w * SHARE
  // Dates keep to the edge of the page or begin under one another; what
  // follows a margin begins under what is above it.
  const edges: ((split: Split) => number)[] =
    side === "after"
      ? [({ own }) => ends(own), ({ own }) => begins(own)]
      : [({ rest }) => begins(rest)]
  const within = Math.max(1, em * 0.25)
  const shorts = splits.filter(isShort)
  const longs = splits.filter((split) => !isShort(split))
  let found: Split[] = []
  for (const edge of edges) {
    const near = sharing(shorts.map(edge), within)
    const short = shorts.filter((_, index) => near.has(index))
    if (short.length <= found.length) {
      continue
    }
    // Longer stretches at an edge of theirs are the lines of a column.
    const among = edges.map((each) => median(short.map(each)))
    const long = longs.filter((split) =>
      edges.some(
        (each, index) => Math.abs(each(split) - among[index]!) <= within
      )
    )
    if (
      long.length <= short.length * 0.2 &&
      // They end where the text of the page does, at its right.
      (side === "before" ||
        (Math.max(...short.map(({ own }) => ends(own))) >
          extent.x + extent.w * 0.95 &&
          Math.min(...short.map(({ own }) => begins(own))) >
            extent.x + extent.w * 0.6))
    ) {
      found = short
    }
  }
  const usable = found.filter(
    ({ own }) =>
      SAYS.test(textOf(own)) &&
      !own.every((word) => BARE.test(word.text) || ITEM.test(word.text))
  )
  // Many one after another are a column or a list of their own.
  const runs: Split[][] = []
  for (const split of usable) {
    const run = runs.at(-1)
    if (run?.at(-1)?.row === split.row - 1) {
      run.push(split)
    } else {
      runs.push([split])
    }
  }
  const alone = runs
    .filter(
      (run) =>
        run.length <= RUN ||
        run.filter(({ own }) => /\d/.test(textOf(own))).length >=
          run.length * DATED
    )
    .flat()
  // An entry stands by the first line of something, where the lines of a
  // column fall anywhere beside those of another.
  const restOf = new Map(splits.map(({ row, rest }) => [row, rest]))
  const main = (row: number) => restOf.get(row) ?? rows[row]!.words
  const inner =
    side === "after"
      ? Math.max(...alone.map(({ rest }) => ends(rest)))
      : extent.x + extent.w
  const opens = ({ row, rest }: Split) => {
    const above = rows[row - 1]
    if (above === undefined || ITEM.test(rest[0]!.text)) {
      return true
    }
    const words = main(row - 1)
    const last = words.at(-1)!
    return (
      rows[row]!.y - (above.y + above.h) > em * 0.6 ||
      CLOSED.test(last.text) ||
      (last.font ?? "") !== (rest[0]!.font ?? "") ||
      last.x + last.w < inner - (inner - extent.x) * 0.15
    )
  }
  if (
    alone.length < 2 ||
    alone.filter(opens).length < alone.length * 0.75 ||
    // Names set side by side are as wide as one another.
    median(alone.map(({ next }) => widthOf(next))) <
      median(alone.map(({ own }) => widthOf(own))) * 1.5 ||
    (side === "before" && !isMargin(rows, alone, em))
  ) {
    return []
  }
  return alone
}

/**
 * Whether what stands before the lines is in a margin of theirs: some of the
 * lines have nothing before them, and the margin holds dates, or hardly
 * anything that is beside no line, as a column of its own does.
 */
function isMargin(
  rows: readonly Line[],
  splits: readonly Split[],
  em: number
): boolean {
  const held = new Set(splits.map(({ row }) => row))
  const edge = median(splits.map(({ rest }) => rest[0]!.x))
  const others = rows.filter((_, index) => !held.has(index))
  const dated = splits.filter(({ own }) => /\d/.test(textOf(own)))
  return (
    others.some((row) => Math.abs(row.x - edge) <= em * 0.5) &&
    (dated.length >= splits.length * DATED ||
      others.filter((row) => row.x + row.w < edge).length <=
        splits.length * 0.3)
  )
}

/**
 * The entries at the edges of the rows, without those of the rows `taken`,
 * which are a table's.
 */
export function entriesOf(
  rows: readonly Line[],
  em: number,
  taken: ReadonlySet<number>
): Entry[] {
  if (rows.length < 3) {
    return []
  }
  const after = atSide(rows, em, "after", taken).map(
    ({ own, rest }): Entry => ({
      words: own,
      side: "after",
      beside: rest.at(-1)!,
    })
  )
  const before = atSide(rows, em, "before", taken).map(
    ({ own, rest }): Entry => ({
      words: own,
      side: "before",
      beside: rest[0]!,
    })
  )
  const held = new Set(after.flatMap(({ words }) => words))
  return [
    ...after,
    ...before.filter(
      ({ words, beside }) =>
        !held.has(beside) && !words.some((word) => held.has(word))
    ),
  ]
}

/**
 * Puts the entries among the blocks: one before its line right before it, one
 * after its line at the end of the item or the paragraph the line opens.
 */
export function withEntries(
  blocks: readonly Block[],
  entries: readonly Entry[],
  blockOf: (words: Word[]) => Block
): Block[] {
  if (entries.length === 0) {
    return [...blocks]
  }
  const besides = new Map(entries.map((entry) => [entry.beside, entry]))
  const out: Block[] = []
  for (const block of blocks) {
    const own = block.lines.map((line) => {
      const all = line.words.flatMap((word) => besides.get(word) ?? [])
      return {
        before: all.find(({ side }) => side === "before"),
        after: all.find(({ side }) => side === "after"),
      }
    })
    if (block.lines.length === 0) {
      out.push(block)
      continue
    }
    const whole = block.table !== undefined || block.lines.length < 2
    let lines: Line[] = []
    let waiting: Entry[] = []
    const close = () => {
      if (lines.length > 0) {
        out.push(
          lines.length === block.lines.length
            ? block
            : { ...block, ...boxOf(lines), lines }
        )
      }
      for (const { words } of waiting) {
        out.push(blockOf(words))
      }
      lines = []
      waiting = []
    }
    block.lines.forEach((line, index) => {
      const { before, after } = own[index]!
      const opens =
        !whole &&
        (before !== undefined ||
          after !== undefined ||
          (waiting.length > 0 && opensItem(line, block.lines[index - 1])))
      if (opens) {
        close()
      }
      if (before !== undefined) {
        out.push(blockOf(before.words))
      }
      if (after !== undefined) {
        waiting.push(after)
      }
      lines.push(line)
    })
    close()
  }
  return out
}

/**
 * Whether these are the numbers of a page's lines, one after another. The
 * numbers of a few items start from one.
 */
const isNumbering = (texts: readonly string[]): boolean =>
  texts.length > 1 &&
  (texts.length > 4 || Number(texts[0]) > 20) &&
  texts.every(
    (text, index) =>
      /^\d+$/.test(text) &&
      (index === 0 || Number(text) === Number(texts[index - 1]) + 1)
  )

/**
 * Whether white that runs down through the rows has columns to its sides:
 * text on both that stands side by side, and not the dots of a list, or a few
 * words here and there that belong to the lines beside them.
 */
export function divides(rows: readonly Line[], [from, to]: Interval): boolean {
  const extent = boxOf(rows)
  const sides = rows.map((row) => ({
    row,
    left: row.words.filter((word) => word.x + word.w <= from + 0.5),
    right: row.words.filter((word) => word.x >= to - 0.5),
  }))
  const lefts = sides.filter(({ left }) => left.length > 0)
  const rights = sides.filter(({ right }) => right.length > 0)
  if (lefts.every(({ left }) => left.every((word) => ITEM.test(word.text)))) {
    return false
  }
  // How far down the page both sides go together.
  const top = Math.max(lefts[0]!.row.y, rights[0]!.row.y) - 0.5
  const bottom = Math.min(lefts.at(-1)!.row.y, rights.at(-1)!.row.y) + 0.5
  const among = (some: typeof sides) =>
    some.filter(({ row }) => row.y >= top && row.y <= bottom)
  const [left, right] = [among(lefts), among(rights)]
  // Lines that alternate down the page, such as headings and what they are
  // over, stand below one another, not side by side.
  const level = (few: typeof sides, many: typeof sides) =>
    few.filter(({ row: a }) =>
      many.some(
        ({ row: b }) =>
          Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) >
          Math.min(a.h, b.h) * 0.2
      )
    ).length >=
    few.length * 0.2
  if (
    left.length === 0 ||
    right.length === 0 ||
    !(left.length < right.length ? level(left, right) : level(right, left))
  ) {
    return false
  }
  // A few short stretches, each beside a line of the other side.
  const belongs = (
    few: typeof sides,
    many: typeof sides,
    own: "left" | "right"
  ) => {
    const other = own === "left" ? "right" : "left"
    const short = few.every(
      (side) =>
        side[own].length <= WORDS && boxOf(side[own]).w <= extent.w * SHARE
    )
    const beside = few.filter((side) => side[other].length > 0)
    const dated = few.filter((side) => /\d/.test(textOf(side[own])))
    return (
      short &&
      !(own === "left" && isNumbering(few.map(({ left: a }) => textOf(a)))) &&
      beside.length >= few.length * 0.9 &&
      dated.length >= few.length * 0.7 &&
      boxOf(many.flatMap((side) => side[other])).w >=
        boxOf(few.flatMap((side) => side[own])).w * 3
    )
  }
  return !belongs(right, left, "right") && !belongs(left, right, "left")
}
