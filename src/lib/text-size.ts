// The sizes the text can be zoomed to, in pixels; 17 is the size it starts
// at.

import { steps } from "./steps"

export const textSizes = steps(
  "reader-text-size",
  [13, 15, 17, 19, 22, 25, 29, 34],
  17
)

/**
 * How large the pages of a PDF are drawn, as a share of the width that fits
 * the view.
 */
export const pageZooms = steps(
  "reader-page-zoom",
  [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3],
  1
)

// iOS zooms into a field with text under 16 px, so there the text is never
// smaller (`TEXT` in `app.tsx`) and the sizes under it look the same.
const SMALLEST =
  typeof CSS !== "undefined" && CSS.supports("-webkit-touch-callout", "none")
    ? 16
    : 0

/** The next size in a direction that looks different, if there is one. */
export function zoomed(
  size: number,
  direction: 1 | -1,
  smallest = SMALLEST
): number | null {
  const shown = Math.max(size, smallest)
  let last = size
  let next = textSizes.next(size, direction)
  while (next !== last && Math.max(next, smallest) === shown) {
    last = next
    next = textSizes.next(next, direction)
  }
  return Math.max(next, smallest) === shown ? null : next
}
