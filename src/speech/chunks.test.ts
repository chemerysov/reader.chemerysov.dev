import { describe, expect, it } from "vitest"

import { chunksOf, splitLong } from "./chunks"

const parts = (text: string, limit: number) =>
  splitLong(text, { start: 0, end: text.length }, limit).map(({ start, end }) =>
    text.slice(start, end)
  )

describe("splitLong", () => {
  it("keeps a short stretch whole, without the space around it", () => {
    expect(parts("  A short sentence.  ", 50)).toEqual(["A short sentence."])
  })

  it("breaks at the last clause boundary in the second half", () => {
    expect(
      parts(
        "First part runs on for a while, second part keeps going; third part ends here.",
        60
      )
    ).toEqual([
      "First part runs on for a while, second part keeps going;",
      "third part ends here.",
    ])
  })

  it("breaks at whitespace when there is no clause boundary", () => {
    expect(
      parts("one two three four five six seven eight nine ten", 20)
    ).toEqual(["one two three four", "five six seven eight", "nine ten"])
  })

  it("cuts inside a word only when it has no whitespace", () => {
    expect(parts("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"])
  })

  it("never exceeds the limit and never loses words", () => {
    const sentence = Array.from(
      { length: 200 },
      (_, i) => `word${i}${i % 7 === 0 ? "," : ""}`
    ).join(" ")
    const pieces = parts(sentence, 80)
    for (const piece of pieces) {
      expect(piece.length).toBeLessThanOrEqual(80)
    }
    expect(pieces.join(" ").split(/\s+/)).toEqual(sentence.split(/\s+/))
  })
})

describe("chunksOf", () => {
  it("gives each sentence its place and its language", () => {
    const text = "One. Two, again.\n\nПривіт, світе."
    expect(chunksOf(text, "en")).toEqual([
      { text: "One.", start: 0, language: "en", runsOn: false },
      { text: "Two, again.", start: 5, language: "en", runsOn: false },
      { text: "Привіт, світе.", start: 18, language: "uk", runsOn: false },
    ])
  })

  it("reads only the stretch asked for", () => {
    expect(chunksOf("One. Two. Three.", "en", 5, 9)).toEqual([
      { text: "Two.", start: 5, language: "en", runsOn: false },
    ])
  })

  it("leaves out what has nothing to say", () => {
    expect(
      chunksOf("Above.\n---\n***\nBelow.", "en").map((c) => c.text)
    ).toEqual(["Above.", "Below."])
  })

  it("cuts a long sentence, and a dense script sooner", () => {
    const long = `${"word ".repeat(100).trim()}.`
    expect(chunksOf(long, "en").map((chunk) => chunk.runsOn)).toEqual([
      true,
      false,
    ])
    const dense = "字".repeat(150)
    expect(
      chunksOf(dense, "zh").every((chunk) => chunk.text.length <= 60)
    ).toBe(true)
  })
})
