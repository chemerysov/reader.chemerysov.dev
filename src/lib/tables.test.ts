import { describe, expect, it } from "vitest"

import { afterCell, isHeaded } from "./tables"

describe("the names of a table's columns", () => {
  it("are told by figures under words", () => {
    expect(
      isHeaded([
        ["Market", "People", "VAT"],
        ["Germany", "83.5", "19"],
        ["France", "69.0", "20"],
      ])
    ).toBe(true)
  })

  it("may be years or units over figures", () => {
    expect(
      isHeaded([
        ["", "2024 £m", "2023 £m"],
        ["Revenue", "389.9", "364.3"],
        ["Profit", "256.3", "258.0"],
      ])
    ).toBe(true)
  })

  it("are not a row of figures like the rows under it", () => {
    expect(
      isHeaded([
        ["Netherlands", "210", "Finland", "59"],
        ["Denmark", "193", "France", "53"],
        ["Luxembourg", "191", "Poland", "51"],
      ])
    ).toBe(false)
  })

  it("are short beside rows of text, or set in capitals", () => {
    const rows = [
      [
        "Germany",
        "A register entry before the first parcel",
        "None for small sellers",
      ],
      [
        "Italy",
        "A fee for pictures of state-owned heritage",
        "To check with a lawyer",
      ],
    ]
    expect(isHeaded([["Country", "Rule", "Relief"], ...rows])).toBe(true)
    expect(isHeaded(rows)).toBe(false)
    expect(
      isHeaded([
        ["COMPANY", "BUYER", "YEAR"],
        ["Zoopla", "Silver Lake", "May"],
        ["Domain", "CoStar", "Feb"],
      ])
    ).toBe(true)
  })

  it("are never told for two columns", () => {
    expect(
      isHeaded([
        ["Name", "Age"],
        ["Ada", "36"],
      ])
    ).toBe(false)
  })
})

describe("what follows a cell", () => {
  const named = { last: false, named: true, columns: 3 }
  it("is a light stop after a short cell and a full one after a long one", () => {
    expect(afterCell("83.5", named)).toBe(";")
    expect(afterCell("83.5", { ...named, named: false })).toBe(",")
    expect(
      afterCell("A register entry before the very first parcel", named)
    ).toBe(".")
    expect(afterCell("None. A paid service", named)).toBe(".")
  })

  it("adds nothing to a cell that ends itself", () => {
    expect(afterCell("No.", named)).toBe("")
    expect(afterCell("Yes", { ...named, last: true })).toBe(".")
    expect(afterCell("Really?", { ...named, last: true })).toBe("")
  })

  it("sets the first of two columns before the second as its name", () => {
    expect(
      afterCell("Germany", { last: false, named: false, columns: 2 })
    ).toBe(":")
  })
})
