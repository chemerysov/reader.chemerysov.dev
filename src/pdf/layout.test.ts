import { describe, expect, it } from "vitest"

import { layOut } from "./layout"
import { byTags } from "./tags"
import { CASES, line, paragraph } from "./layout.cases"
import { linesOf } from "./lines"
import { pageText } from "./text"
import type { Block, Region, Reads } from "./types"

const PAGE = { width: 600, height: 800 }
const READS = {
  captions: true,
  footnotes: false,
  tables: false,
  references: false,
  formulas: false,
  charts: false,
  pictures: false,
  running: false,
  marks: false,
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
    // As a browser prints one: five sixths of the size, a little higher.
    const printed = line("made in Vietnam.", 50, 200, 18)
    printed.push({ text: "1", x: 197, y: 195.8, w: 6, h: 15.75, size: 15 })
    expect(
      linesOf(printed)[0]?.words.find((word) => word.text === "1")?.raised
    ).toBe(true)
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
    const blocks = laid("a short table of names and figures")
    expect(blocks.map((block) => block.kind)).toEqual(["table"])
    expect(said(blocks)).toBe("")
    expect(said(blocks, TABLES)).toBe(
      "Model: Plain; Top-1: 28.5; Top-5: 10.0.\n\nModel: Residual; Top-1: 25.0; Top-5: 7.8."
    )
  })
})

const TABLES = { ...READS, tables: true }
const laid = (name: string) => {
  const found = CASES.find((each) => each.name === name)!
  return layOut(found.words, PAGE, found.regions)
}

describe("tables", () => {
  const RULES = [
    "Rule: Product safety [20]; What it requires: A kit for ages 14 and over is an ordinary product under this rule. An operator must be named on the pack. Relief for a small seller: None. The operator can be a paid service.",
    "Rule: Consumer rights [36]; What it requires: Fourteen days to withdraw without a reason. Relief for a small seller: Goods made to order are excluded (Article 16(c)).",
    "Rule: Guarantee; What it requires: At least two years; Relief for a small seller: None.",
  ]

  it("reads cells that run over lines, with no rule drawn, under their names", () => {
    const blocks = laid(
      "a table of wrapped cells without rules, under a heading"
    )
    expect(blocks.map((block) => block.kind)).toEqual([
      "paragraph_title",
      "table",
      "text",
    ])
    expect(said(blocks, TABLES).split("\n\n")).toEqual([
      "7.1 Rules for sellers",
      ...RULES,
      "Each rule is taken from the act itself and not from a summary of it, which the notes at the end set out.",
    ])
  })

  it("finds the rows and columns of a table the layout model told", () => {
    const blocks = laid("the same table told by the layout model")
    expect(blocks.map((block) => block.kind)).toEqual([
      "paragraph_title",
      "table",
    ])
    expect(said(blocks, TABLES).split("\n\n").slice(1)).toEqual(RULES)
  })

  it("reads each line of an account as a row, under names of two lines", () => {
    const blocks = laid(
      "an account, its lines in groups, under names of two lines"
    )
    const table = blocks.find((block) => block.kind === "table")?.table
    expect(table?.header).toBe(true)
    expect(table?.rows.length).toBe(7)
    expect(said(blocks, TABLES).split("\n\n").slice(0, 3)).toEqual([
      "Income statement",
      "Revenue; 2024 £m: 389.9; 2023 £m: 364.3.",
      "Administrative expenses; 2024 £m: (133.6); 2023 £m: (106.3).",
    ])
  })

  it("keeps apart columns whose names nearly touch", () => {
    const blocks = laid("names wider than the figures under them")
    expect(said(blocks, TABLES).split("\n\n")[0]).toBe(
      "Market: Germany; People, m: 83.5; Spending per person, $000: 33.1; VAT, %: 19."
    )
  })

  it("reads two columns as a name and what is said of it", () => {
    const blocks = laid("a table of two columns")
    expect(said(blocks, TABLES).split("\n\n")).toEqual([
      "Country: Point.",
      "Germany: A packaging register entry before the first parcel, with no least quantity.",
      "Italy: A fee for pictures of state-owned heritage.",
      "France: French in offers, packs and instructions.",
    ])
  })

  it("takes neither columns of text nor a list for a table", () => {
    const columns = laid("two columns of text whose paragraphs break together")
    expect(columns.some((block) => block.kind === "table")).toBe(false)
    expect(said(columns, TABLES)).toMatch(
      /^The first column .* a little below it\.\n\nThe second column /s
    )
    const list = laid("a list with its numbers in a column of their own")
    expect(list.some((block) => block.kind === "table")).toBe(false)
  })

  it("leaves out a chart told by its axis, and keeps what is around it", () => {
    const blocks = laid("a chart, its labels and its axis")
    expect(blocks.find((block) => block.kind === "chart")?.lines.length).toBe(5)
    expect(said(blocks, TABLES)).toBe(
      "Figure 2. Demand per person in four markets.\n\nDemand is highest in the north, where spending is higher and the hobby is older."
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

describe("a page by its structure, and its charts", () => {
  const ALL: Reads = {
    captions: true,
    footnotes: true,
    tables: true,
    references: true,
    formulas: true,
    charts: true,
    pictures: true,
    running: true,
    marks: true,
  }
  const readAll = (name: string) => {
    const { words, regions, tags } = CASES.find((each) => each.name === name)!
    const own = structuredClone(words)
    const blocks =
      tags === undefined ? layOut(own, PAGE, regions) : byTags(own, tags, PAGE)
    expect(blocks).not.toBeNull()
    return pageText(blocks!, ALL).spoken.split("\n\n")
  }

  it("follows the structure the file carries", () => {
    expect(readAll("a slide by the structure its file carries")).toEqual([
      "Start in the home market",
      "First",
      "The price of a building-set is the same.",
      "Then",
      "Building sets go abroad in large orders.",
      "Home market: +25%, +6%.",
      "30 other markets: +18%, +7%.",
      "Packing; By hand: First 500 sets; By a factory: From 5,000 sets.",
      "A box of bricks.",
      "1 A note on prices.",
      "A made-up slide, 26 December 2026",
      "9",
    ])
  })

  it("goes without a structure that leaves the page's words out", () => {
    const { words } = CASES.find((each) => each.tags !== undefined)!
    const half = { role: "Document", children: [{ role: "P", children: [1] }] }
    expect(byTags(structuredClone(words), half, PAGE)).toBeNull()
  })

  it("keeps the lines of a row together where its cells wrap by themselves", () => {
    expect(readAll("a table of acts and what they say")).toEqual([
      "Safety Act, section 5 Every product sold must be safe, toy or not. No producer shall sell a product unless it is safe.",
      "Safety Act, section 9 Its maker keeps an analysis. Before a product is sold, its maker carries out an analysis of its risks and draws up the documents that describe the product and what matters for its safety.",
    ])
  })

  it("reads cards side by side one after another", () => {
    expect(readAll("cards side by side")).toEqual([
      "We sell in the home market first, where the team lives and knows the shops.",
      "Then come the places that share a language with the first, so nothing is translated.",
      "The union comes last, one language after another, since it asks for a firm there.",
    ])
  })

  it("reads a chart by its labels, and loses no word", () => {
    expect(
      readAll(
        "a chart, a note and the foot of a page, and words left out by the model"
      )
    ).toEqual([
      "Italy: 535 million.",
      "Spain: 513 million.",
      "The figures are of nights that people spent in any place",
      "1 Counted by the office of statistics.",
      "Nights, 2025",
    ])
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
    ).toBe("pages 12-14 and Anglo-Saxon")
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
    expect(said([marked], { ...READS, marks: true })).toBe("as shown 3 before.")
  })

  it("reads a formula where it stands, and notes in the margin, when asked", () => {
    const blocks = [
      blockOf("text", ["The energy is"], 100),
      blockOf("display_formula", ["E = m c 2"], 200),
      blockOf("text", ["where m is the mass."], 300),
      blockOf("aside_text", ["See Einstein."], 300),
    ]
    expect(said(blocks)).toBe("The energy is where m is the mass.")
    expect(said(blocks, { ...READS, formulas: true, footnotes: true })).toBe(
      "The energy is\n\nE = m c 2\n\nwhere m is the mass.\n\nSee Einstein."
    )
  })
})

/** What is said of one of the made-up pages. */
const readCase = (name: string) => {
  const { words, regions } = structuredClone(
    CASES.find((each) => each.name === name)!
  )
  return said(layOut(words, PAGE, regions), { ...READS, running: true })
}

describe("what stands at the edge of a line", () => {
  const CV_READ = [
    "Mara Lindqvist",
    "York, UK | mara@example.com | example.com/mara",
    "EXPERIENCE",
    "Harbour Trust, Records Officer",
    "2021 to now",
    "● Kept the registers of 4,000 boats from their first survey to the day each was sold",
    "Leeds, UK",
    "● Wrote the yearly report on moorings with two colleagues and presented it to the board, with the harbour master and the heads of both yards",
    "● Moved the paper files into a database",
    "Northern Tide Tables, Editor",
    "2018 to 2021",
    "● Checked the tide tables of eleven ports against the gauges",
    "Remote",
    "Museum of Rope, Assistant",
    "2016 to 2018",
    "● Led tours of the ropewalk for schools, in groups of up to thirty",
    "Hull, UK",
    "Lamp Room, Volunteer",
    "2015",
    "● Cleaned and lit the lamps on open days",
    "Whitby, UK",
    "● Trained two others",
  ]

  it("reads the date and the place of an entry with its line", () => {
    expect(
      readCase("a CV with its dates and places at the right").split("\n\n")
    ).toEqual(CV_READ)
  })

  it("reads it down the page also where the model is mistaken", () => {
    expect(
      readCase(
        "a CV whose regions are out of order, one of them a table that is none"
      ).split("\n\n")
    ).toEqual(CV_READ)
  })

  it("reads a date in the margin before the text beside it", () => {
    const spoken = readCase("dates in a margin before their text")
    expect(spoken.split("\n\n").map((each) => each.slice(0, 16))).toEqual([
      "EXPERIENCE",
      "2021 to now",
      "Harbour Trust, L",
      "2018 to 2021",
      "Northern Tide Ta",
      "2016 to 2018",
      "Museum of Rope, ",
      "2015",
      "Lamp Room, Whitb",
    ])
  })

  it("keeps a narrow column of its own apart", () => {
    const spoken = readCase("a narrow column beside a wide one")
    expect(spoken).toContain("CONTACT York mara@example.com SKILLS Maps")
    expect(spoken).toContain("likes a tidy register and a clear report")
  })

  it("keeps the numbers of lines out of the text", () => {
    expect(readCase("lines numbered in the margin")).toContain(
      "alone? We ask this of eleven ports whose gauges"
    )
  })
})
