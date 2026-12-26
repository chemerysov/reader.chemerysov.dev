// The charts of a page, told without the layout model by the figures along
// their axes: a row or a column of figures that rise by the same step and
// stand the same distance apart, with labels around it that are no table. And
// what is read of a chart: each label with the figures beside it.

import { boxOf, median } from "./lines"
import type { Block, Line, Table, Word } from "./types"

// Labels of a chart stand at least this share of their size apart.
const APART = 1
// The figures of an axis, from three of them on.
const TICKS = 3
// How the caption of a figure or a table opens.
const CAPTION = /^(?:fig(?:ure)?|table|chart|exhibit|plate)\.?\s+\d+[.:\s]/i

/** The amount a word stands for, if it is a figure. */
function amountOf(text: string): number | null {
  const bare = text.replace(/[\s$€£¥%,']/g, "").replace(/[–−]/g, "-")
  const match = /^(-?\d+(?:\.\d+)?)(?:[kmbx]|bn|tn|pp|bp|bps)?$/i.exec(bare)
  return match === null ? null : Number(match[1])
}

const middle = (word: Word) => word.x + word.w / 2

/** The longest run of the amounts, from `from` on, that rises or falls by one step. */
function runFrom(
  amounts: readonly (number | null)[],
  places: readonly number[],
  from: number
): number {
  const first = amounts[from]
  const second = amounts[from + 1]
  if (first == null || second == null || second === first) {
    return 1
  }
  const step = second - first
  const stride = places[from + 1]! - places[from]!
  let length = 2
  while (from + length < amounts.length) {
    const next = amounts[from + length]
    const gap = places[from + length]! - places[from + length - 1]!
    if (
      next == null ||
      Math.abs(next - amounts[from + length - 1]! - step) >
        Math.abs(step) * 0.001 ||
      Math.abs(gap - stride) > Math.abs(stride) * 0.25
    ) {
      break
    }
    length++
  }
  return length
}

/** The words of a line in stretches, each a label of its own. */
function labelsOf(line: Line): Word[][] {
  const labels: Word[][] = []
  line.words.forEach((word, index) => {
    const before = line.words[index - 1]
    if (
      before !== undefined &&
      word.x - (before.x + before.w) < Math.max(word.size, before.size) * APART
    ) {
      labels.at(-1)!.push(word)
    } else {
      labels.push([word])
    }
  })
  return labels
}

/** A line of nothing but labels: a few words each, no sentence. */
function isLabels(line: Line, body: number): boolean {
  const labels = labelsOf(line)
  const text = line.words.map((word) => word.text).join(" ")
  return (
    line.words.every((word) => word.size <= body * 1.05) &&
    labels.every((label) => label.length <= 4) &&
    !CAPTION.test(text) &&
    (labels.length > 1 ||
      line.words.every((word) => amountOf(word.text) !== null) ||
      (line.words.length <= 3 && !/[.!?:]$/.test(text)))
  )
}

/**
 * The lines of each chart among the lines of a page, as places in `lines`.
 * `body` is the size of the page's running text.
 */
export function chartsIn(lines: readonly Line[], body: number): number[][] {
  const taken = new Set<number>()
  const charts: number[][] = []
  const near = (a: Line, b: Line) =>
    Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h) <= body * 4
  /** Takes the lines from `top` to `bottom`, and the labels around them. */
  const take = (top: number, bottom: number) => {
    let from = top
    while (
      from > 0 &&
      !taken.has(from - 1) &&
      isLabels(lines[from - 1]!, body) &&
      near(lines[from - 1]!, lines[from]!)
    ) {
      from--
    }
    let to = bottom
    while (
      to + 1 < lines.length &&
      !taken.has(to + 1) &&
      isLabels(lines[to + 1]!, body) &&
      near(lines[to]!, lines[to + 1]!)
    ) {
      to++
    }
    const chart: number[] = []
    for (let index = from; index <= to; index++) {
      taken.add(index)
      chart.push(index)
    }
    charts.push(chart)
  }

  // An axis along the bottom: figures in a row, with nothing above them in
  // columns of their own, as the figures of a table have.
  lines.forEach((line, index) => {
    if (taken.has(index) || line.words.length < TICKS) {
      return
    }
    const amounts = line.words.map((word) => amountOf(word.text))
    if (amounts.filter((each) => each !== null).length < amounts.length * 0.8) {
      return
    }
    const places = line.words.map(middle)
    let ticks: Word[] = []
    for (let from = 0; from < amounts.length; from++) {
      const length = runFrom(amounts, places, from)
      if (length >= TICKS && length > ticks.length) {
        ticks = line.words.slice(from, from + length)
      }
    }
    if (ticks.length === 0) {
      return
    }
    const size = median(ticks.map((word) => word.size))
    // What stands in the columns of a table: the words above it, and the
    // figures of a row under it.
    const below = lines[index + 1]
    const around = [
      ...[lines[index - 1], lines[index - 2]]
        .filter((each) => each !== undefined)
        .filter((each) => near(each, line))
        .map((each) => each.words),
      ...(below !== undefined && near(below, line)
        ? [below.words.filter((word) => amountOf(word.text) !== null)]
        : []),
    ]
    const aligned = ticks.filter((tick) =>
      around.some((words) =>
        words.some(
          (word) =>
            Math.abs(middle(word) - middle(tick)) < size * 0.5 ||
            Math.abs(word.x - tick.x) < size * 0.3 ||
            Math.abs(word.x + word.w - (tick.x + tick.w)) < size * 0.3
        )
      )
    )
    if (around.length === 0 || aligned.length * 2 > ticks.length) {
      return
    }
    take(index, index)
  })

  // An axis up the side: figures one under another, most of them alone on
  // their lines.
  const firsts = lines.map((line, index) =>
    taken.has(index) ? null : (line.words[0] ?? null)
  )
  for (let from = 0; from < lines.length; from++) {
    const first = firsts[from]
    if (first == null || taken.has(from)) {
      continue
    }
    // The lines below whose first word keeps to the same edge.
    const column = [from]
    for (let next = from + 1; next < lines.length; next++) {
      const word = firsts[next]
      if (
        word != null &&
        !taken.has(next) &&
        (Math.abs(word.x - first.x) < first.size * 0.3 ||
          Math.abs(word.x + word.w - (first.x + first.w)) < first.size * 0.3)
      ) {
        column.push(next)
      }
    }
    const amounts = column.map((index) => amountOf(firsts[index]!.text))
    const places = column.map((index) => lines[index]!.y)
    const length = runFrom(amounts, places, 0)
    if (length < TICKS) {
      continue
    }
    const ticks = column.slice(0, length)
    const alone = ticks.filter((index) => lines[index]!.words.length === 1)
    const between = lines
      .slice(ticks[0], ticks.at(-1)! + 1)
      .every((line) => isLabels(line, body))
    if (alone.length * 2 > ticks.length && between) {
      take(ticks[0]!, ticks.at(-1)!)
    }
  }
  return charts
}

// What a chart says of a label: +25%, £19, a third of the price.
const VALUE = /^[^\p{L}\d]{0,3}\d/u
// A label has at most this many words.
const LABEL_WORDS = 8

const wordsIn = (lines: readonly Line[]) => lines.flatMap((line) => line.words)

const textIn = (lines: readonly Line[]) =>
  wordsIn(lines)
    .map((word) => word.text)
    .join(" ")

/** Whether a stretch of words is a figure, and what is said of it. */
export const isValue = (lines: readonly Line[]) => VALUE.test(textIn(lines))

/** Whether a line is the scale of an axis, which says nothing by itself. */
function isScale(line: Line): boolean {
  const amounts = line.words.map((word) => amountOf(word.text))
  return (
    amounts.length >= TICKS &&
    amounts.every((each) => each !== null) &&
    runFrom(amounts, line.words.map(middle), 0) === amounts.length
  )
}

/**
 * What is read of the lines of a chart, a row for each label with the
 * figures beside it and under it, or null when there is nothing to read.
 */
export function chartOf(lines: readonly Line[]): Table | null {
  const rows: Line[][][] = []
  for (const line of lines) {
    if (isScale(line)) {
      continue
    }
    const cells = labelsOf(line).map((words): Line[] => [
      { ...boxOf(words), words },
    ])
    const last = rows.at(-1)
    if (
      last !== undefined &&
      last.length > 1 &&
      cells.length === 1 &&
      isValue(cells[0]!)
    ) {
      // A second figure for the label above it.
      last.push(cells[0]!)
    } else {
      rows.push(cells)
    }
  }
  return rows.length === 0 ? null : { rows, header: false }
}

/** A part that may be a label of a chart, or a figure in one. */
const isShort = (block: Block | undefined): block is Block =>
  block !== undefined &&
  ["footnote", "number", "text"].includes(block.kind) &&
  block.table === undefined &&
  block.lines.length === 1 &&
  block.lines[0]!.words.length <= LABEL_WORDS &&
  !/[.:;]$/.test(textIn(block.lines))

/**
 * The chart that the parts from `from` on are, told by figures that stand
 * beside labels, with where it ends, or null when they are none.
 */
export function labelledFrom(
  blocks: readonly Block[],
  from: number
): { table: Table; end: number } | null {
  const rows: Block[][] = []
  let end = from
  // The rows up to the last one that has a figure, and where they end.
  let whole = 0
  let valued = 0
  for (let block = blocks[end]; isShort(block); block = blocks[++end]) {
    const row = rows.at(-1)
    const [label] = row ?? []
    if (row === undefined || label === undefined) {
      if (isValue(block.lines)) {
        break
      }
      rows.push([block])
      continue
    }
    const beside =
      block.x > label.x + label.w &&
      block.y < label.y + label.h &&
      block.y + block.h > label.y
    const below =
      row.length > 1 &&
      block.x > label.x + label.w &&
      block.y >= label.y &&
      block.y < label.y + label.h * 2
    if (!isValue(block.lines) || (!beside && !below)) {
      // A label, which may open with a figure: 30 other markets.
      rows.push([block])
      continue
    }
    row.push(block)
    if (row.length === 2) {
      valued++
    }
    whole = rows.length
  }
  if (valued < 2) {
    return null
  }
  const kept = rows.slice(0, whole)
  return {
    table: {
      rows: kept.map((row) => row.map((block) => block.lines)),
      header: false,
    },
    end: from + kept.flat().length,
  }
}
