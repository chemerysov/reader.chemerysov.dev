// The charts of a page, told without the layout model by the figures along
// their axes: a row or a column of figures that rise by the same step and
// stand the same distance apart, with labels around it that are no table.

import { median } from "./lines"
import type { Line, Word } from "./types"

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
