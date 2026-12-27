import { expect, test } from "vitest"

import { formatTime, lettersOf, Remaining } from "./remaining"

test("a time is told to the minute", () => {
  expect(formatTime(0)).toBe("<1m")
  expect(formatTime(29)).toBe("<1m")
  expect(formatTime(31)).toBe("1m")
  expect(formatTime(59 * 60 + 29)).toBe("59m")
  expect(formatTime(59 * 60 + 31)).toBe("1h00m")
  expect(formatTime(86 * 60)).toBe("1h26m")
  expect(formatTime(125 * 60)).toBe("2h05m")
})

test("figures and characters that stand for a word weigh more", () => {
  expect(lettersOf("It is late.")).toBe(8)
  expect(lettersOf("In 1998")).toBe(14)
  expect(lettersOf("日本")).toBe(6)
})

test("the times on either side of a piece make up the whole", () => {
  const remaining = new Remaining()
  const text = "a".repeat(120)
  remaining.begin([
    { text, pause: 0 },
    { text, pause: 0.5 },
    { text, pause: 0.5 },
  ])
  expect(remaining.at(0, "one")).toEqual({ read: 0, left: 31 })
  expect(remaining.at(2, "one").read).toBeCloseTo(20.5)
  expect(remaining.at(2, "one").left).toBeCloseTo(10.5)
  // Past the last piece nothing is left.
  expect(remaining.at(3, "one")).toEqual({ read: 31, left: 0 })
})

test("the pace is learnt from what a voice has said", () => {
  const remaining = new Remaining()
  const text = "a".repeat(1000)
  remaining.begin([{ text, pause: 0 }])
  const guessed = remaining.at(0, "slow").left
  for (let i = 0; i < 100; i++) {
    remaining.hear("slow", text, 100)
  }
  expect(remaining.at(0, "slow").left).toBeGreaterThan(99)
  expect(remaining.at(0, "slow").left).toBeLessThanOrEqual(100)
  expect(remaining.at(0, "another").left).toBe(guessed)
})
