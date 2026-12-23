// The runs of read text on the page, each with where it starts in the spoken
// text, and how places in the one are found in the other.

export type Run = { node: Text; at: number }

/**
 * The runs under an element, in the order they are read, as `document.tsx`
 * marks them.
 */
export function readRuns(root: Element): Run[] {
  const runs: Run[] = []
  for (const element of root.querySelectorAll<HTMLElement>("[data-at]")) {
    const node = element.firstChild
    if (node instanceof Text) {
      runs.push({ node, at: Number(element.dataset["at"]) })
    }
  }
  return runs
}

/** The place in the spoken text of a place in a run, or null outside them. */
export function spokenOffset(
  runs: Run[],
  node: Node,
  offset: number
): number | null {
  const run = runs.find((each) => each.node === node)
  return run === undefined ? null : run.at + offset
}

// The last run starting before `offset`, or at it when `at` is allowed.
function lastBefore(runs: Run[], offset: number, at: boolean): number {
  let low = 0
  let high = runs.length
  while (low < high) {
    const middle = (low + high) >> 1
    const start = runs[middle]?.at ?? 0
    if (start < offset || (at && start === offset)) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low - 1
}

/**
 * The page's range for a stretch of the spoken text. An end that falls
 * between runs moves to the run before it, a start to the run after it.
 */
export function rangeOf(runs: Run[], start: number, end: number): Range | null {
  const first = lastBefore(runs, start, true)
  const firstRun = runs[first]
  const startsInside =
    firstRun !== undefined && start <= firstRun.at + firstRun.node.length
  const from = startsInside ? firstRun : runs[first + 1]
  const to = runs[lastBefore(runs, end, false)]
  if (from === undefined || to === undefined) {
    return null
  }
  const range = new Range()
  range.setStart(from.node, startsInside ? start - from.at : 0)
  range.setEnd(to.node, Math.min(end - to.at, to.node.length))
  return range
}

/**
 * The place in the spoken text of a boundary of a selection, which may sit
 * between runs or in text that is not read: then the start of the next run.
 */
export function boundaryOffset(
  runs: Run[],
  node: Node,
  offset: number,
  length: number
): number {
  const direct = spokenOffset(runs, node, offset)
  if (direct !== null) {
    return direct
  }
  const point = new Range()
  point.setStart(node, offset)
  let low = 0
  let high = runs.length
  while (low < high) {
    const middle = (low + high) >> 1
    const run = runs[middle]
    if (run !== undefined && point.comparePoint(run.node, 0) < 0) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return runs[low]?.at ?? length
}
