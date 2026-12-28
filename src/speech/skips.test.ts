import { describe, expect, it } from "vitest"

import { chunksOf } from "./chunks"
import { NO_SKIPS, silenced } from "./skips"

const MARKS = { marks: true, parentheses: false, brackets: false }
const BRACKETS = { marks: false, parentheses: true, brackets: true }
/** What is left to say, its blanks closed up. */
const left = (text: string, skips = MARKS) =>
  silenced(text, skips).replace(/ +/g, " ")

describe("what is shown but not said", () => {
  it("keeps the text as long as it was", () => {
    const text = "Sets rose 18% [7]. Revenue rose too.³"
    expect(silenced(text, MARKS)).toHaveLength(text.length)
    expect(silenced(text, MARKS)).toBe("Sets rose 18%    . Revenue rose too. ")
    expect(silenced(text, NO_SKIPS)).toBe(
      "Sets rose 18%  7 . Revenue rose too.³"
    )
    const plain = "Nothing here points to a source (or a note)."
    expect(silenced(plain, NO_SKIPS)).toBe(plain)
  })

  it("sets a number that is said apart from the word before it", () => {
    expect(silenced("the city[1] and its laws.[2][3]", NO_SKIPS)).toBe(
      "the city 1, and its laws. 2, 3 "
    )
    expect(silenced("the laws.[note 2] He stays[4].", NO_SKIPS)).toBe(
      "the laws. note 2, He stays 4 ."
    )
    expect(silenced("as was found.3 Then more", NO_SKIPS)).toBe(
      "as was found,3 Then more"
    )
    expect(silenced("version 2.5 of Fig.3 [sic]", NO_SKIPS)).toBe(
      "version 2.5 of Fig.3 [sic]"
    )
  })

  it("leaves out numbers in square brackets that point to a source", () => {
    expect(left("market [11, 10, 12] . That")).toBe("market . That")
    expect(left("as shown [4–6], and [a] here[note 2]")).toBe(
      "as shown , and here "
    )
    expect(left("a star[*] and a cross [†]")).toBe("a star and a cross ")
    expect(left("a claim[citation needed] and a note[^1].")).toBe(
      "a claim and a note ."
    )
    // Words in brackets are no mark.
    expect(left("the [sic] spelling of [1998] papers")).toBe(
      "the [sic] spelling of papers"
    )
  })

  it("leaves out raised figures and daggers, but not the square of a unit", () => {
    expect(left("the claim¹ holds.²³ An area of 5 m² and 10² items†")).toBe(
      "the claim holds. An area of 5 m² and 10² items "
    )
  })

  it("leaves out a figure set against the end of a clause", () => {
    expect(left("as was found.3 Then came more,12 and “so on.”4")).toBe(
      "as was found. Then came more, and “so on.” "
    )
    // Not the number of a figure, a year or a decimal.
    expect(left("See Fig.3 and No.5 of 2019.5 and version.2024 too")).toBe(
      "See Fig.3 and No.5 of 2019.5 and version.2024 too"
    )
  })

  it("leaves out what stands in brackets, when asked", () => {
    expect(left("A kit (of 300 bricks) costs £60 [see below].", BRACKETS)).toBe(
      "A kit costs £60 ."
    )
    expect(left("Outer (with (inner) parts) text", BRACKETS)).toBe("Outer text")
    // A bracket that is part of a name stays.
    expect(left("f(x) under Article 16(c) applies", BRACKETS)).toBe(
      "f(x) under Article 16(c) applies"
    )
    expect(left("An open (bracket\nthat never) closes", BRACKETS)).toBe(
      "An open (bracket\nthat never) closes"
    )
  })

  it("leaves out one kind of bracket and reads the other", () => {
    const text = "A kit (of 300 bricks) costs £60 [see below]."
    expect(left(text, { ...BRACKETS, brackets: false })).toBe(
      "A kit costs £60 [see below]."
    )
    expect(left(text, { ...BRACKETS, parentheses: false })).toBe(
      "A kit (of 300 bricks) costs £60 ."
    )
  })

  it("blanks the pieces spoken, where they stand, and drops an empty one", () => {
    const text = "Growth held [7]. (See the appendix.) It ended.²"
    expect(
      chunksOf(text, "en", 0, text.length, {
        marks: true,
        parentheses: true,
        brackets: true,
      })
    ).toEqual([
      { text: "Growth held    .", start: 0, language: "en", runsOn: false },
      { text: "It ended. ", start: 37, language: "en", runsOn: false },
    ])
  })
})
