// Pages made up of words set where a printed page would have them, for the
// tests of the layout here and of its port in the iOS app
// (`ios/tools/export.mjs` writes what this code makes of each).

import type { Marked, Tag } from "./tags"
import type { Region, Word } from "./types"

export type Case = {
  name: string
  words: Marked[]
  regions: Region[] | null
  /** The structure its file carries, if it has one. */
  tags?: Tag
}

/** Words set as a line of text from `x`, each letter half its size wide. */
export function line(text: string, x: number, y: number, size = 10): Word[] {
  const words: Word[] = []
  let at = x
  for (const word of text.split(" ")) {
    const w = word.length * size * 0.5
    words.push({ text: word, x: at, y, w, h: size * 1.1, size })
    at += w + size * 0.3
  }
  return words
}

/** A line of text that ends at `right`, as figures in a column do. */
export function lineTo(
  text: string,
  right: number,
  y: number,
  size = 10
): Word[] {
  const words = line(text, 0, y, size)
  const last = words.at(-1)!
  const shift = right - (last.x + last.w)
  for (const word of words) {
    word.x += shift
  }
  return words
}

/** Lines of text one under another, as a paragraph is set. */
export function paragraph(
  lines: string[],
  x: number,
  y: number,
  size = 10
): Word[] {
  return lines.flatMap((text, row) => line(text, x, y + row * size * 1.3, size))
}

/**
 * A table without rules: every cell's lines from the left edge of its
 * column, the rows `gap` apart. Returns its words and where it ends.
 */
function grid(
  rows: string[][][],
  columns: number[],
  y: number,
  { size = 9, gap = 9 }: { size?: number; gap?: number } = {}
): { words: Word[]; bottom: number } {
  const words: Word[] = []
  let top = y
  for (const row of rows) {
    const tallest = Math.max(...row.map((cell) => cell.length))
    row.forEach((cell, column) => {
      words.push(...paragraph(cell, columns[column]!, top, size))
    })
    top += tallest * size * 1.3 + gap
  }
  return { words, bottom: top }
}

const RULES = grid(
  [
    [["Rule"], ["What it requires"], ["Relief for a small seller"]],
    [
      ["Product safety [20]"],
      [
        "A kit for ages 14 and over is an ordinary",
        "product under this rule. An operator must",
        "be named on the pack.",
      ],
      ["None. The operator can be", "a paid service"],
    ],
    [
      ["Consumer rights", "[36]"],
      ["Fourteen days to withdraw without a reason"],
      ["Goods made to order are", "excluded (Article 16(c))."],
    ],
    [["Guarantee"], ["At least two years"], ["None"]],
  ],
  [60, 170, 400],
  140
)

const ACCOUNT_Y = 300
const ACCOUNT_ROWS: [string, string, string][] = [
  ["Revenue", "389.9", "364.3"],
  ["Administrative expenses", "(133.6)", "(106.3)"],
  ["Operating profit", "256.3", "258.0"],
  ["Financial income", "2.6", "2.1"],
  ["Financial expenses", "(0.5)", "(0.4)"],
  ["Profit before tax", "258.4", "259.7"],
]
// Lines of an account, kept in groups by the white between them, under
// names of columns that take two lines.
const ACCOUNT: Word[] = [
  ...lineTo("2024", 420, ACCOUNT_Y, 9),
  ...lineTo("2023", 500, ACCOUNT_Y, 9),
  ...lineTo("£m", 420, ACCOUNT_Y + 11.7, 9),
  ...lineTo("£m", 500, ACCOUNT_Y + 11.7, 9),
  ...ACCOUNT_ROWS.flatMap(([name, now, before], row) => {
    const y = ACCOUNT_Y + 30 + row * 11.7 + Math.floor(row / 3) * 8
    return line(name, 60, y, 9).concat(
      lineTo(now, 420, y, 9),
      lineTo(before, 500, y, 9)
    )
  }),
]

const MARKETS: [string, string, string, string][] = [
  ["Germany", "83.5", "33.1", "19"],
  ["Netherlands", "18.1", "31.7", "21"],
  ["France", "69.0", "26.5", "20"],
  ["Italy", "58.9", "25.1", "22"],
  ["Poland", "36.4", "16.4", "23"],
]
// Figures under names wider than they are, which nearly touch.
const WIDE_NAMES: Word[] = [
  ...lineTo("Spending", 330, 100, 8),
  ...lineTo("People,", 262, 109.6, 8),
  ...lineTo("per person,", 330, 109.6, 8),
  ...line("Market", 60, 119.2, 8),
  ...lineTo("m", 262, 119.2, 8),
  ...lineTo("$000", 330, 119.2, 8),
  ...lineTo("VAT, %", 400, 119.2, 8),
  ...MARKETS.flatMap(([market, people, spending, vat], row) => {
    const y = 136 + row * 17
    return line(market, 60, y, 8).concat(
      lineTo(people, 262, y, 8),
      lineTo(spending, 330, y, 8),
      lineTo(vat, 400, y, 8)
    )
  }),
]

const BARS = ["Germany 96", "Austria 88", "Sweden 82", "Ireland 76"]
// A chart of bars: a name and a figure by each, an axis under them.
const CHART: Word[] = [
  ...line("Figure 2. Demand per person in four markets.", 60, 200),
  ...BARS.flatMap((bar, row) => {
    const [name = "", figure = ""] = bar.split(" ")
    return lineTo(name, 150, 224 + row * 16, 8).concat(
      line(figure, 160 + Number(figure) * 2, 224 + row * 16, 8)
    )
  }),
  ...["0", "50", "100", "150"].flatMap((tick, index) =>
    line(tick, 156 + index * 100, 292, 8)
  ),
  ...paragraph(
    [
      "Demand is highest in the north, where spending is",
      "higher and the hobby is older.",
    ],
    60,
    330
  ),
]

const TWO_COLUMNS: Word[] = [
  ...paragraph(
    [
      "The first column opens the argument",
      "with a plain sentence and goes on",
      "for a line more than it needs.",
    ],
    50,
    120
  ),
  ...paragraph(
    ["A second paragraph of the first", "column follows a little below it."],
    50,
    170
  ),
  ...paragraph(
    [
      "The second column takes it up",
      "where the first one left it, and",
      "ends on its own third line here.",
    ],
    320,
    120
  ),
  ...paragraph(
    ["Its second paragraph stands level", "with the one beside it."],
    320,
    170
  ),
]

// A sentence with a raised figure as a browser prints one, at five sixths
// of the size of the words, and a figure that is one of the words.
const RAISED: Word[] = [
  ...line("Bricks made in Vietnam pay 12.5%.", 60, 120, 18),
  { text: "1", x: 371, y: 115.8, w: 6, h: 15.75, size: 15 },
  ...line("The rate of 2 cents is older.", 60, 150, 18),
  // After the only word of its line.
  ...line("Vietnam.", 60, 180, 18),
  { text: "2", x: 134.8, y: 175.8, w: 6, h: 15.75, size: 15 },
]

/** Words under a mark, and parts of a page's structure over marks. */
const under = (mark: number, words: Word[]): Marked[] =>
  words.map((word) => Object.assign(word, { mark }))
const tag = (role: string, ...children: (Tag | number)[]): Tag => ({
  role,
  children,
})

// A slide as a browser prints it, the parts of which its file names: cards
// side by side, a chart of bars, a table with an empty corner, notes, and
// the foot of the page. Its number is in no part.
const BARS_OF: [string, string, string][] = [
  ["Home market", "+25%", "+6%"],
  ["30 other markets", "+18%", "+7%"],
]
const SLIDE: Marked[] = [
  ...under(1, line("Start in the home market", 40, 60, 20)),
  ...under(2, line("First", 40, 100, 12)),
  ...under(
    3,
    paragraph(["The price of a building-", "set is the same."], 40, 118)
  ),
  ...under(4, line("Then", 320, 100, 12)),
  ...under(
    5,
    paragraph(["Building sets go abroad in", "large orders."], 320, 118)
  ),
  ...BARS_OF.flatMap(([name, sets, toys], row) => [
    ...under(10 + row * 3, line(name, 40, 180 + row * 40)),
    ...under(11 + row * 3, line(sets, 200, 180 + row * 40)),
    ...under(12 + row * 3, line(toys, 170, 194 + row * 40)),
  ]),
  ...under(21, line("By hand", 200, 300)),
  ...under(22, line("By a factory", 400, 300)),
  ...under(23, line("Packing", 40, 318)),
  ...under(24, line("First 500 sets", 200, 318)),
  ...under(25, line("From 5,000 sets", 400, 318)),
  ...under(30, line("1", 40, 700, 6)),
  ...under(31, line("A note on prices.", 46, 702, 8)),
  ...under(32, line("A made-up slide, 26 December 2026", 40, 770, 8)),
  ...line("9", 550, 770, 8),
]
const SLIDE_TAGS = tag(
  "Document",
  tag(
    "NonStruct",
    tag("H2", tag("NonStruct", 1)),
    tag("H3", 2),
    tag("P", 3),
    tag("H3", 4),
    tag("P", 5),
    ...BARS_OF.flatMap((_, row) =>
      [10, 11, 12].map((mark) => tag("P", tag("Span", mark + row * 3)))
    ),
    tag(
      "Table",
      tag("TR", tag("TH"), tag("TH", 21), tag("TH", 22)),
      tag("TBody", tag("TR", tag("TD", 23), tag("TD", 24), tag("TD", 25)))
    ),
    { role: "Figure", alt: "A box of bricks", children: [] },
    tag("P", tag("Span", 30), 31),
    tag("NonStruct", tag("P", 32))
  )
)

// The act and what it says, each row's cells wrapped by themselves, so that
// their lines do not stand side by side.
const LAWS: Word[] = [
  ...paragraph(["Safety Act, section 5"], 40, 100, 9),
  ...paragraph(["Every product sold must be", "safe, toy or not."], 40, 113, 8),
  ...paragraph(
    ["No producer shall sell a product unless it is safe."],
    220,
    101
  ),
  ...paragraph(["Safety Act, section 9"], 40, 160, 9),
  ...paragraph(["Its maker keeps an analysis."], 40, 173, 8),
  ...paragraph(
    [
      "Before a product is sold, its maker carries out an",
      "analysis of its risks and draws up the documents that",
      "describe the product and what matters for its safety.",
    ],
    220,
    161
  ),
]

export const CASES: Case[] = [
  {
    name: "a slide by the structure its file carries",
    words: SLIDE,
    regions: null,
    tags: SLIDE_TAGS,
  },
  {
    name: "a table of acts and what they say",
    words: LAWS,
    regions: [{ kind: "table", x: 35, y: 95, w: 480, h: 110 }],
  },
  {
    name: "cards side by side",
    words: [
      [
        "We sell in the home",
        "market first, where",
        "the team lives and",
        "knows the shops.",
      ],
      [
        "Then come the places",
        "that share a language",
        "with the first, so",
        "nothing is translated.",
      ],
      [
        "The union comes last,",
        "one language after",
        "another, since it asks",
        "for a firm there.",
      ],
    ].flatMap((card, column) => paragraph(card, 40 + column * 180, 200)),
    regions: null,
  },
  {
    name: "a chart, a note and the foot of a page, and words left out by the model",
    words: [
      ...line("Italy", 60, 100),
      ...line("535 million", 300, 100),
      ...line("Spain", 60, 120),
      ...line("513 million", 280, 120),
      ...paragraph(
        ["The figures are of nights that people spent in any", "place"],
        60,
        180
      ),
      ...line("1", 60, 700, 6),
      ...line("Counted by the office of statistics.", 66, 702, 8),
      ...line("Nights, 2025", 60, 770, 8),
    ],
    regions: [
      { kind: "chart", x: 55, y: 95, w: 320, h: 40 },
      { kind: "text", x: 55, y: 176, w: 220, h: 30 },
      { kind: "footer", x: 55, y: 696, w: 300, h: 16 },
    ],
  },
  {
    name: "a raised figure that points to a source",
    words: RAISED,
    regions: null,
  },
  {
    name: "a table of wrapped cells without rules, under a heading",
    words: [
      ...line("7.1 Rules for sellers", 60, 112, 13),
      ...RULES.words,
      ...paragraph(
        [
          "Each rule is taken from the act itself and not from a",
          "summary of it, which the notes at the end set out.",
        ],
        60,
        RULES.bottom + 14
      ),
    ],
    regions: null,
  },
  {
    name: "the same table told by the layout model",
    words: [...line("7.1 Rules for sellers", 60, 112, 13), ...RULES.words],
    regions: [
      { kind: "paragraph_title", x: 55, y: 108, w: 300, h: 20 },
      { kind: "table", x: 55, y: 134, w: 500, h: RULES.bottom - 134 },
    ],
  },
  {
    name: "an account, its lines in groups, under names of two lines",
    words: [...line("Income statement", 60, 270, 13), ...ACCOUNT],
    regions: null,
  },
  {
    name: "names wider than the figures under them",
    words: WIDE_NAMES,
    regions: null,
  },
  {
    name: "a table of two columns",
    words: grid(
      [
        [["Country"], ["Point"]],
        [
          ["Germany"],
          [
            "A packaging register entry before the first parcel,",
            "with no least quantity.",
          ],
        ],
        [["Italy"], ["A fee for pictures of state-owned heritage."]],
        [["France"], ["French in offers, packs and instructions."]],
      ],
      [60, 150],
      120
    ).words,
    regions: null,
  },
  {
    name: "a short table of names and figures",
    words: [
      ["Model", "Top-1", "Top-5"],
      ["Plain", "28.5", "10.0"],
      ["Residual", "25.0", "7.8"],
    ].flatMap((cells, row) =>
      cells.flatMap((cell, column) =>
        line(cell, 60 + column * 150, 300 + row * 14)
      )
    ),
    regions: null,
  },
  {
    name: "a chart, its labels and its axis",
    words: CHART,
    regions: null,
  },
  {
    name: "two columns of text whose paragraphs break together",
    words: TWO_COLUMNS,
    regions: null,
  },
  {
    name: "a list with its numbers in a column of their own",
    words: [
      ["1.", "Start in the home market, where no border is crossed."],
      ["2.", "Treat the largest market as one for bulk orders only."],
      ["3.", "Enter the union once, then language by language."],
    ].flatMap(([mark, text], row) =>
      line(mark!, 60, 120 + row * 24).concat(line(text!, 78, 120 + row * 24))
    ),
    regions: null,
  },
]
