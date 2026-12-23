import { describe, expect, it } from "vitest"

import { layOut, linesOf } from "./layout"
import { pageText } from "./text"
import type { Block, Region, Word } from "./types"

const PAGE = { width: 600, height: 800 }
const READS = {
  captions: true,
  footnotes: false,
  tables: false,
  references: false,
}

/** Words set as a line of text, each letter half its size wide. */
function line(text: string, x: number, y: number, size = 10): Word[] {
  const words: Word[] = []
  let at = x
  for (const word of text.split(" ")) {
    const w = word.length * size * 0.5
    words.push({ text: word, x: at, y, w, h: size * 1.1, size })
    at += w + size * 0.3
  }
  return words
}

/** Lines of text one under another, as a paragraph is set. */
function paragraph(lines: string[], x: number, y: number, size = 10): Word[] {
  return lines.flatMap((text, row) => line(text, x, y + row * size * 1.3, size))
}

const said = (blocks: Block[], reads = READS) => pageText(blocks, reads).spoken

/** A block of a kind, its lines set one under another. */
function blockOf(kind: Block["kind"], lines: string[], y: number): Block {
  const set = lines.map((text, row) => line(text, 50, y + row * 13))
  return {
    kind,
    x: 50,
    y,
    w: 300,
    h: lines.length * 13,
    lines: set.map((words) => ({ x: 50, y, w: 300, h: 11, words })),
  }
}

describe("lines", () => {
  it("puts words that stand side by side in one line, from the left", () => {
    const lines = linesOf([
      ...line("second line", 50, 120),
      ...line("line first", 110, 100),
      ...line("The", 50, 100),
    ])
    expect(
      lines.map((each) => each.words.map((word) => word.text).join(" "))
    ).toEqual(["The line first", "second line"])
  })

  it("marks the number of a footnote raised beside a word", () => {
    const words = line("as shown before", 50, 100)
    words.push({ text: "3", x: 132, y: 97, w: 4, h: 7, size: 6.5 })
    const [only] = linesOf(words)
    expect(only?.words.find((word) => word.text === "3")?.raised).toBe(true)
    expect(only?.words.find((word) => word.text === "shown")?.raised).toBe(
      undefined
    )
  })
})

describe("layout by geometry", () => {
  it("reads two columns one after the other, under a title across both", () => {
    const blocks = layOut(
      [
        ...line("A Title Across The Whole Page", 150, 60, 18),
        ...paragraph(
          ["left one left one left one", "left two left two left two"],
          50,
          120
        ),
        ...paragraph(
          ["left three left three left", "left four left four."],
          50,
          160
        ),
        ...paragraph(
          ["right one right one right", "right two right two right"],
          320,
          120
        ),
        ...paragraph(
          ["right three right three", "right four right four."],
          320,
          160
        ),
      ],
      { ...PAGE, first: true },
      null
    )
    const text = said(blocks)
    expect(text.startsWith("A Title Across The Whole Page\n\n")).toBe(true)
    expect(text.indexOf("left four")).toBeLessThan(text.indexOf("right one"))
    expect(text.indexOf("left one")).toBeLessThan(text.indexOf("left three"))
    expect(blocks[0]?.kind).toBe("doc_title")
  })

  it("leaves out a running head, a foot and the page's number", () => {
    const blocks = layOut(
      [
        ...line("xiv chronology", 50, 28, 9),
        ...paragraph(
          [
            "The body of the page is here and it",
            "runs on for a line or two more.",
          ],
          50,
          200
        ),
        ...line("A Book About Things", 50, 770, 9),
        ...line("xiii", 300, 700, 9),
        ...line("14", 540, 770, 9),
      ],
      PAGE,
      null
    )
    expect(blocks.map((block) => block.kind)).toEqual([
      "header",
      "text",
      "number",
      "footer",
    ])
    expect(said(blocks)).toBe(
      "The body of the page is here and it runs on for a line or two more."
    )
  })

  it("takes a line that the pages around repeat for a running head", () => {
    const words = [
      ...line("Chapter 3 The Long Title Of It", 50, 90, 10),
      ...paragraph(["Text of the page here.", "And more of it."], 50, 200),
    ]
    const kinds = (furniture: Set<string>) =>
      layOut(words, { ...PAGE, furniture }, null).map((block) => block.kind)
    expect(kinds(new Set())).toEqual(["text", "text"])
    expect(kinds(new Set(["chapter # the long title of it"]))).toEqual([
      "header",
      "text",
    ])
  })

  it("tells a heading by its larger letters", () => {
    const blocks = layOut(
      [
        ...line("2. Related Work", 50, 200, 13),
        ...paragraph(
          ["Some text that follows the heading", "for two lines or so."],
          50,
          225
        ),
      ],
      PAGE,
      null
    )
    expect(blocks.map((block) => block.kind)).toEqual([
      "paragraph_title",
      "text",
    ])
  })

  it("tells a caption by how it opens", () => {
    const blocks = layOut(
      [
        ...paragraph(["Text above the figure,", "of two lines."], 50, 200),
        ...line("Figure 2. What the figure shows.", 50, 300, 9),
        ...paragraph(["Text below it,", "of two lines too."], 50, 340),
      ],
      PAGE,
      null
    )
    expect(blocks.map((each) => each.kind)).toEqual([
      "text",
      "figure_title",
      "text",
    ])
  })

  it("reads a table row by row, and only when asked", () => {
    const rows = [
      ["Model", "Top-1", "Top-5"],
      ["Plain", "28.5", "10.0"],
      ["Residual", "25.0", "7.8"],
    ]
    const blocks = layOut(
      rows.flatMap((cells, row) =>
        cells.flatMap((cell, column) =>
          line(cell, 60 + column * 150, 300 + row * 14)
        )
      ),
      PAGE,
      null
    )
    expect(blocks.map((block) => block.kind)).toEqual(["table"])
    expect(said(blocks)).toBe("")
    expect(said(blocks, { ...READS, tables: true })).toBe(
      "Model Top-1 Top-5 Plain 28.5 10.0 Residual 25.0 7.8"
    )
  })
})

describe("layout by regions", () => {
  const words = [
    ...paragraph(["left text here", "and more."], 50, 100),
    ...paragraph(["right text here", "and the rest."], 320, 100),
    ...line("axis label", 330, 320, 7),
    ...line("Figure 1. What it shows.", 320, 380, 9),
    ...line("12", 300, 770, 9),
  ]
  const regions: Region[] = [
    { kind: "text", x: 45, y: 95, w: 200, h: 35 },
    { kind: "chart", x: 320, y: 300, w: 200, h: 60 },
    { kind: "figure_title", x: 315, y: 375, w: 220, h: 16 },
    { kind: "text", x: 315, y: 95, w: 200, h: 35 },
    { kind: "number", x: 295, y: 765, w: 20, h: 14 },
  ]

  it("gives each region its words, in the order of the regions", () => {
    const blocks = layOut(words, PAGE, regions)
    expect(blocks.map((block) => block.kind)).toEqual(
      regions.map((region) => region.kind)
    )
    expect(said(blocks)).toBe(
      "left text here and more.\n\nFigure 1. What it shows.\n\nright text here and the rest."
    )
    expect(said(blocks, { ...READS, captions: false })).toBe(
      "left text here and more.\n\nright text here and the rest."
    )
  })

  it("reads a paragraph the model missed, after the block above it", () => {
    const missed = paragraph(
      [
        "a paragraph that no region covers at all",
        "but which is plainly part of the text.",
      ],
      50,
      150
    )
    const blocks = layOut([...words, ...missed], PAGE, regions)
    const text = said(blocks)
    expect(text.indexOf("and more.")).toBeLessThan(
      text.indexOf("a paragraph that no region")
    )
    expect(text.indexOf("a paragraph that no region")).toBeLessThan(
      text.indexOf("right text here")
    )
  })

  it("falls back on geometry when no region holds a word", () => {
    const blocks = layOut(words, PAGE, [
      { kind: "image", x: 0, y: 500, w: 10, h: 10 },
    ])
    expect(said(blocks)).toContain("left text here")
  })
})

describe("the spoken text of a page", () => {
  it("makes a word cut by the end of a line whole", () => {
    const text = pageText(
      [blockOf("text", ["an exam-", "ple of a well-", "known thing."], 100)],
      READS
    )
    expect(text.spoken).toBe("an example of a wellknown thing.")
    const cut = text.places.find((place) => place.word.text === "exam-")
    expect(text.spoken.slice(cut?.at, cut?.end)).toBe("exam")
  })

  it("keeps the hyphen of a line that ends in a number or a capital", () => {
    expect(
      said([blockOf("text", ["pages 12-", "14 and Anglo-", "Saxon"], 100)])
    ).toBe("pages 12- 14 and Anglo- Saxon")
  })

  it("reads a paragraph that runs over two columns as one", () => {
    expect(
      said([
        blockOf("text", ["The sentence starts here and"], 100),
        blockOf("text", ["goes on in the next column."], 100),
        blockOf("text", ["Another paragraph."], 200),
      ])
    ).toBe(
      "The sentence starts here and goes on in the next column.\n\nAnother paragraph."
    )
  })

  it("reads a caption once the sentence around it has ended", () => {
    expect(
      said([
        blockOf("text", ["The sentence starts here and"], 100),
        blockOf("figure_title", ["Figure 1. A chart."], 300),
        blockOf("text", ["goes on after the figure."], 400),
        blockOf("text", ["Then another."], 500),
      ])
    ).toBe(
      "The sentence starts here and goes on after the figure.\n\nFigure 1. A chart.\n\nThen another."
    )
  })

  it("leaves out raised marks and the dots of a table of contents", () => {
    const contents = blockOf("content", ["Chapter One ........ 12"], 100)
    const marked = blockOf("text", ["as shown 3 before."], 200)
    marked.lines[0]!.words[2]!.raised = true
    expect(said([contents, marked])).toBe("Chapter One 12\n\nas shown before.")
  })
})
