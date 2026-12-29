import { expect, test } from "vitest"

import {
  atSide,
  floatingFrame,
  FLIGHT,
  GAP,
  movedBy,
  reach,
  SETTLE,
} from "./island"
import { Motion } from "./motion"

const FRAME = 1 / 60

/** Every value a motion takes until it stands still. */
function run(motion: Motion): number[] {
  const values = []
  for (let i = 0; i < 300 && motion.moving; i++) {
    motion.step(FRAME)
    values.push(motion.value)
  }
  return values
}

test("a spring ends at its target, within a second", () => {
  const motion = new Motion(1)
  motion.spring(0, FLIGHT)
  const values = run(motion)
  expect(motion.value).toBe(0)
  expect(values.length).toBeLessThan(60)
  expect(Math.min(...values)).toBeGreaterThan(-0.03)
})

test("turned round halfway, it goes on without a jump", () => {
  const motion = new Motion(1)
  motion.spring(0, FLIGHT)
  let last = 1
  for (let i = 0; i < 90; i++) {
    if (i === 8 || i === 14 || i === 30) {
      motion.spring(1 - motion.target, FLIGHT)
    }
    motion.step(FRAME)
    expect(Math.abs(motion.value - last)).toBeLessThan(0.16)
    last = motion.value
  }
  expect(motion.value).toBe(1)
})

test("the hardest throw across a phone stays on the screen", () => {
  const { width } = reach(
    { width: 430, height: 800 },
    { width: 54, height: 279 }
  )
  const motion = new Motion(0)
  motion.spring(1, SETTLE, (2 * Math.PI) / SETTLE.duration)
  expect((Math.max(...run(motion)) - 1) * width).toBeLessThan(GAP)
})

test("a way without motion takes its time and no more", () => {
  const motion = new Motion(0)
  motion.ease(1, 0.2)
  expect(run(motion).length).toBe(12)
  expect(motion.value).toBe(1)
})

test("the pill stays in its room and rests at the nearer side", () => {
  const room = { x: -10, y: -500, width: 390, height: 700 }
  const pill = { width: 54, height: 279 }
  const far = movedBy({ x: 1, y: 1 }, { x: -9000, y: 9000 }, reach(room, pill))
  expect(floatingFrame(room, pill, far)).toEqual({
    x: room.x + GAP,
    y: room.y + room.height - GAP - pill.height,
    ...pill,
  })
  expect(atSide({ x: 0.49, y: 0.3 })).toEqual({ x: 0, y: 0.3 })
  expect(atSide({ x: 0.5, y: 0.3 })).toEqual({ x: 1, y: 0.3 })
})
