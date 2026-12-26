// The speeds a reading can play at. Speech is always generated at the model's
// own pace and sped up afterwards (`./stretch.ts`).

import { steps } from "@/lib/steps"

/** The speeds are quarters, so this many stand between two whole ones. */
export const QUARTERS = 4

export const speeds = steps(
  "reader-speed",
  // 0.75, 1, 1.25 and so on to 4.
  Array.from({ length: 14 }, (_, index) => (index + 3) / QUARTERS),
  1
)

export function formatSpeed(speed: number): string {
  return `${speed}×`
}
