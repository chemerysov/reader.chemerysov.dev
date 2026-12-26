import { describe, expect, it } from "vitest"

import { line } from "./layout.cases"
import { copied, type Picked, printedOf } from "./printed"
import { pageText } from "./text"
import type { Block, Kind, Line } from "./types"

const READS = {
  captions: true,
  footnotes: false,
  tables: true,
  references: false,
  formulas: false,
  charts: false,
  pictures: false,
  running: false,
  marks: false,
}

const lineOf = (text: string, x: number, y: number): Line => ({
  x,
  y,
  w: 300,
  h: 11,
  words: line(text, x, y),
})

const blockOf = (kind: Kind, lines: string[], y: number): Block => ({
  kind,
  x: 50,
  y,
  w: 300,
  h: lines.length * 13,
  lines: lines.map((text, row) => lineOf(text, 50, y + row * 13)),
})

/** Every word of the pages, as if all were selected. */
const all = (...pages: Block[][]): Picked[] =>
  pages.flatMap((blocks, page) =>
    printedOf(blocks, pageText(blocks, READS)).map((piece) => ({
      page,
      piece,
      from: 0,
      to: piece.word.text.length,
    }))
  )

const cell = (text: string, column: number, row: number) =>
  text === "" ? [] : [lineOf(text, 50 + column * 100, 50 + row * 20)]

describe("what is copied", () => {
  it("has a space at the end of a line, and a cut word whole", () => {
    expect(
      copied(
        all([
          blockOf("text", ["by a machine", "that is remem-", "bered well"], 50),
          blockOf("text", ["A new one."], 120),
        ])
      )
    ).toBe("by a machine that is remembered well\n\nA new one.")
  })

  it("goes on over the end of a page, without its head and number", () => {
    expect(
      copied(
        all(
          [blockOf("text", ["it goes on"], 50), blockOf("number", ["12"], 700)],
          [blockOf("header", ["Title"], 20), blockOf("text", ["to here."], 50)]
        )
      )
    ).toBe("it goes on to here.")
    expect(copied(all([blockOf("number", ["12"], 700)]))).toBe("12")
  })

  it("has the words that are not read, and marks where they stand", () => {
    const [first] = blockOf("text", ["as shown"], 50).lines
    first!.words.push({
      text: "3",
      x: first!.words.at(-1)!.x + first!.words.at(-1)!.w,
      y: 48,
      w: 4,
      h: 7,
      size: 6.5,
      raised: true,
    })
    first!.words.push(...line("before", 120, 50))
    expect(
      copied(
        all([
          { ...blockOf("text", [], 50), lines: [first!] },
          blockOf("footnote", ["3 A note."], 700),
        ])
      )
    ).toBe("as shown3 before\n\n3 A note.")
  })

  it("has what is not read where it is printed", () => {
    // The layout lists a chart before all that is read.
    const chart = { ...blockOf("chart", ["Germany"], 90), h: 20 }
    const words = all([
      chart,
      blockOf("text", ["Above it."], 50),
      blockOf("text", ["Below it."], 150),
      blockOf("header", ["Title"], 10),
    ]).map(({ piece }) => piece.word.text)
    expect(words.join(" ")).toBe("Title Above it. Germany Below it.")
  })

  it("sets a table in rows and columns, its names once", () => {
    const table: Block = {
      ...blockOf("table", [], 50),
      table: {
        header: true,
        rows: [
          ["Rule", "What", "Fee"],
          ["Safety", "", "None"],
          ["", "Two years", "5"],
        ].map((row, y) => row.map((text, x) => cell(text, x, y))),
      },
    }
    const printed = all([table])
    // Said with every row, and lit up or gone to in none.
    expect(printed.slice(0, 3).map(({ piece }) => piece.at)).toEqual([
      null,
      null,
      null,
    ])
    expect(printed).toHaveLength(8)
    expect(copied(printed)).toBe(
      "Rule\tWhat\tFee\nSafety\t\tNone\n\tTwo years\t5"
    )
  })

  it("puts no space between lines of Chinese, and one after a bullet", () => {
    expect(copied(all([blockOf("text", ["大声朗读", "有助于"], 50)]))).toBe(
      "大声朗读有助于"
    )
    expect(copied(all([blockOf("text", ["Buy", "• milk", "• rye"], 50)]))).toBe(
      "Buy\n• milk\n• rye"
    )
  })
})
