/**
 * The values in order, in a new array. Not `toSorted`, which Chrome 109, the
 * last for Windows 7 and 8, lacks.
 */
export function sorted<T>(
  values: Iterable<T>,
  compare: (a: T, b: T) => number
): T[] {
  // oxlint-disable-next-line unicorn/no-array-sort -- A copy is sorted.
  return [...values].sort(compare)
}
