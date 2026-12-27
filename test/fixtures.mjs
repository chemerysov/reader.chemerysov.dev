// The PDFs the checks read, made here so that none is borrowed: a paper in
// two columns with a chart, a table, a footnote and running heads; the same
// paper as pictures of its pages, slightly askew, as a scan is, and that scan
// with a line of text stamped on it; a report whose tables have no rules
// around their cells, with a chart and numbered sources; a page whose title
// is the name of the file it was printed from; and a long
// book with a table of contents. With them, for the checks of other kinds of
// file: a novel as an EPUB, long enough to be opened as a book, a picture of
// a page, and the files of `test/fixtures/import/`. They are made once, with
// Chromium, and kept in node_modules/.cache/reader-fixtures/.
//   node test/fixtures.mjs
import { existsSync, readFileSync } from "node:fs"
import { cp, mkdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { strToU8, zipSync } from "fflate"
import { chromium } from "playwright"

const KEPT = resolve("node_modules/.cache/reader-fixtures")
// Raised when the fixtures change, so that old ones are made again.
const VERSION = 14

/** What the paper says, for the checks to look for. */
export const PAPER = {
  title: "Listening to Long Documents",
  head: "A MADE-UP PAPER FOR READER",
  abstract:
    "This paper was written to be read aloud by a machine that has never seen it.",
  left: [
    "The first column opens the argument with a plain sentence.",
    "A reader who listens cannot glance back, so the order of the words is everything.",
  ],
  right: [
    "The second column takes the argument up where the first one left it.",
    "Nothing in a chart should be read as if it were a sentence.",
  ],
  caption: "Figure 1. Hours of listening in four made-up months.",
  chartLabel: "Quartile",
  tableCaption: "Table 1. Three voices and their imaginary speeds.",
  tableCell: "Marigold",
  footnote: "The numbers in this paper were invented for the purpose.",
  second: [
    "The second page begins in the left column again.",
    "Whoever follows the highlighted word should find it where the voice is.",
  ],
  last: "The last sentence of the paper closes the argument.",
  reference: "Imaginary, A. (2026). A book that does not exist.",
}

const FILL = [
  "Sentences of ordinary length follow one another here without any wish to be remembered.",
  "Their only work is to fill the column as the text of a real paper would, with words of many lengths and an occasional comma.",
  "Characteristically, typesetting programmes hyphenate extraordinarily long words at the ends of lines, which the reader must undo.",
  "Paragraphs end, and others begin, much as they do in everything that has ever been printed.",
]

const fill = (count, from = 0) =>
  Array.from({ length: count }, (_, i) => FILL[(from + i) % FILL.length]).join(
    " "
  )

const STYLE = `
  @page { size: 8.5in 11in; margin: 0; }
  * { box-sizing: border-box; }
  html { font-family: "Times New Roman", Times, serif; font-size: 10pt; }
  body { margin: 0; }
  .page { position: relative; width: 8.5in; height: 11in; overflow: hidden;
    page-break-after: always; background: white; }
  .head { position: absolute; top: 0.45in; left: 0.9in; right: 0.9in;
    font-size: 8pt; letter-spacing: 0.05em; color: #333;
    display: flex; justify-content: space-between; }
  .number { position: absolute; bottom: 0.45in; left: 0; right: 0;
    text-align: center; font-size: 9pt; }
  .title { position: absolute; top: 1in; left: 0.9in; right: 0.9in;
    text-align: center; }
  .title h1 { font-size: 20pt; margin: 0 0 10pt; }
  .title p { margin: 0; font-size: 11pt; }
  .column { position: absolute; width: 3.2in; text-align: justify;
    hyphens: auto; line-height: 1.25; }
  .left { left: 0.9in; }
  .right { left: 4.4in; }
  h2 { font-size: 12pt; margin: 0 0 5pt; }
  p { margin: 0 0 7pt; text-indent: 0; }
  .caption { font-size: 9pt; margin: 4pt 0 10pt; text-align: left; }
  .footnote { position: absolute; left: 0.9in; width: 3.2in; bottom: 0.95in;
    font-size: 8pt; border-top: 0.5pt solid #000; padding-top: 3pt;
    width: 3.2in; }
  .footnote::before { content: ""; }
  table { border-collapse: collapse; width: 100%; font-size: 9pt;
    margin-bottom: 4pt; }
  th, td { border-top: 0.5pt solid #000; border-bottom: 0.5pt solid #000;
    padding: 3pt 6pt; text-align: left; }
  svg text { font-family: Helvetica, Arial, sans-serif; font-size: 7pt; }
  sup { font-size: 6.5pt; line-height: 0; }
`

const chart = `
  <svg viewBox="0 0 230 120" width="3.2in" height="1.67in">
    <rect x="0.5" y="0.5" width="229" height="119" fill="#fff" stroke="#999"/>
    <line x1="30" y1="100" x2="220" y2="100" stroke="#000"/>
    <line x1="30" y1="10" x2="30" y2="100" stroke="#000"/>
    <rect x="45" y="60" width="28" height="40" fill="#4f5bd5"/>
    <rect x="90" y="40" width="28" height="60" fill="#4f5bd5"/>
    <rect x="135" y="25" width="28" height="75" fill="#4f5bd5"/>
    <rect x="180" y="50" width="28" height="50" fill="#4f5bd5"/>
    <text x="59" y="112" text-anchor="middle">Quartile 1</text>
    <text x="104" y="112" text-anchor="middle">Quartile 2</text>
    <text x="149" y="112" text-anchor="middle">Quartile 3</text>
    <text x="194" y="112" text-anchor="middle">Quartile 4</text>
    <text x="26" y="103" text-anchor="end">0</text>
    <text x="26" y="63" text-anchor="end">20</text>
    <text x="26" y="23" text-anchor="end">40</text>
  </svg>`

const paper = `<!doctype html><html lang="en"><meta charset="utf-8">
<title>${PAPER.title}</title><style>${STYLE}</style><body>
<div class="page">
  <div class="head"><span>${PAPER.head}</span><span>DECEMBER 2026</span></div>
  <div class="title">
    <h1>${PAPER.title}</h1>
    <p>Ada Example and Ben Sample</p>
    <p>Institute of Things That Were Made Up</p>
  </div>
  <div class="column left" style="top: 2.4in">
    <h2>Abstract</h2>
    <p>${PAPER.abstract} ${fill(3)}</p>
    <h2>1. Introduction</h2>
    <p>${PAPER.left[0]} ${fill(4, 1)}</p>
    <p>${PAPER.left[1]}<sup>1</sup> ${fill(3, 2)} The last sentence of this
    column is cut in two by the end of the column, and goes on</p>
  </div>
  <div class="footnote"><sup>1</sup> ${PAPER.footnote}</div>
  <div class="column right" style="top: 2.4in">
    ${chart}
    <p class="caption">${PAPER.caption}</p>
    <p>at the top of the next one, below the chart. ${PAPER.right[0]} ${fill(4, 3)}</p>
    <p>${PAPER.right[1]} ${fill(5)}</p>
  </div>
  <div class="number">1</div>
</div>
<div class="page">
  <div class="head"><span>${PAPER.head}</span><span>DECEMBER 2026</span></div>
  <div class="column left" style="top: 1in">
    <p>${PAPER.second[0]} ${fill(6, 1)}</p>
    <h2>2. Following the Voice</h2>
    <p>${PAPER.second[1]} ${fill(7, 2)}</p>
    <p>${fill(5, 3)}</p>
  </div>
  <div class="column right" style="top: 1in">
    <p class="caption">${PAPER.tableCaption}</p>
    <table>
      <tr><th>Voice</th><th>Speed</th><th>Pitch</th><th>Grade</th></tr>
      <tr><td>${PAPER.tableCell}</td><td>1.20</td><td>Low</td><td>B</td></tr>
      <tr><td>Juniper</td><td>0.95</td><td>High</td><td>A</td></tr>
      <tr><td>Bramble</td><td>1.05</td><td>Middle</td><td>C</td></tr>
    </table>
    <p style="margin-top: 10pt">${fill(6)}</p>
    <p>${fill(3, 2)} ${PAPER.last}</p>
    <h2>References</h2>
    <p>[1] ${PAPER.reference}</p>
    <p>[2] Nobody, B. (2025). Another book that does not exist either.</p>
  </div>
  <div class="number">2</div>
</div>
</body></html>`

/** What the report says, for the checks to look for. */
export const REPORT = {
  title: "Selling Kits Abroad",
  opening:
    "Toy sales in the twelve countries rose in 2025 [7]. Building sets rose faster,",
  marked: "their sixth year of growth in a row.",
  // The names of the columns, said before every cell, have no place there.
  rows: [
    "Product safety [20] A kit for ages 14 and over is an ordinary product under this rule.",
    "address. None. The operator can be a paid service Consumer rights [36]",
    "Fourteen days to withdraw without a reason Goods made to the buyer's order",
    "Guarantee At least two years None",
  ],
  caption: "Figure 1. Demand per person in four markets.",
  chartLabel: "Sweden",
  after: "Demand is highest in the north, where spending is higher.",
  account: [
    "Revenue 389.9 364.3",
    "Administrative expenses (133.6) (106.3)",
    "Profit before tax 258.4 259.7",
  ],
  pairs: ["Germany A packaging register entry", "Italy A fee for pictures"],
}

// A report as a browser prints one: tables with no rules but a faint line
// under each row, their cells running over several lines; a chart of bars;
// numbers in brackets and raised that point to its sources.
const report = `<!doctype html><html lang="en"><meta charset="utf-8">
<title>${REPORT.title}</title><style>
  @page { size: 8.27in 11.69in; margin: 0; }
  * { box-sizing: border-box; }
  html { font-family: Helvetica, Arial, sans-serif; font-size: 10.5pt; line-height: 1.45; }
  body { margin: 0; }
  .page { position: relative; width: 8.27in; height: 11.69in; padding: 0.9in;
    overflow: hidden; page-break-after: always; background: white; }
  h1 { font-size: 19pt; margin: 0 0 10pt; }
  h2 { font-size: 13pt; margin: 14pt 0 6pt; }
  p { margin: 0 0 8pt; }
  .ref { font-size: 0.78em; color: #777; }
  sup { font-size: 6.5pt; line-height: 0; }
  table { border-collapse: collapse; width: 100%; font-size: 9pt; line-height: 1.35;
    margin: 4pt 0 9pt; }
  th { text-align: left; font-weight: 600; border-bottom: 1pt solid #191919;
    padding: 4pt 6pt 4pt 0; vertical-align: bottom; }
  td { border-bottom: 0.5pt solid #d9d9d9; padding: 4pt 6pt 4pt 0; vertical-align: top; }
  .n { text-align: right; font-variant-numeric: tabular-nums; }
  .account td, .account th { border: 0; padding: 1pt 6pt 1pt 0; }
  .account .gap td { padding-top: 7pt; }
  .caption { font-size: 9.5pt; margin: 10pt 0 4pt; }
  svg text { font-size: 8pt; }
  .number { position: absolute; bottom: 0.45in; right: 0.9in; font-size: 9pt; color: #777; }
</style><body>
<div class="page">
  <h1>${REPORT.title}</h1>
  <p>${REPORT.opening} ${REPORT.marked}<sup>2</sup> Buyers are no longer mainly
  children <span class="ref">[9, 10]</span>, and the largest market is the home one.</p>
  <h2>1. Rules for sellers</h2>
  <table>
    <thead><tr><th>Rule</th><th>What it requires</th><th>Relief for a small seller</th></tr></thead>
    <tbody>
    <tr><td>Product safety <span class="ref">[20]</span></td><td>A kit for ages 14 and over is an
      ordinary product under this rule. An operator in the union must be named on the pack,
      with a postal and an electronic address.</td><td>None. The operator can be a paid service</td></tr>
    <tr><td>Consumer rights <span class="ref">[36]</span></td><td>Fourteen days to withdraw without a
      reason</td><td>Goods made to the buyer's order are excluded</td></tr>
    <tr><td>Guarantee</td><td>At least two years</td><td>None</td></tr>
    </tbody>
  </table>
  <p>Each rule is taken from the act itself and not from a summary of it.</p>
  <h2>2. Demand</h2>
  <p class="caption"><b>Figure 1.</b> Demand per person in four markets.</p>
  <svg viewBox="0 0 460 120" width="6.4in" height="1.67in">
    <text x="78" y="20" text-anchor="end">Germany</text><rect x="84" y="10" width="192" height="13" fill="#2a78d6"/><text x="282" y="20">96</text>
    <text x="78" y="42" text-anchor="end">Austria</text><rect x="84" y="32" width="176" height="13" fill="#2a78d6"/><text x="266" y="42">88</text>
    <text x="78" y="64" text-anchor="end">Sweden</text><rect x="84" y="54" width="164" height="13" fill="#2a78d6"/><text x="254" y="64">82</text>
    <text x="78" y="86" text-anchor="end">Ireland</text><rect x="84" y="76" width="152" height="13" fill="#2a78d6"/><text x="242" y="86">76</text>
    <text x="84" y="110" text-anchor="middle">0</text><text x="184" y="110" text-anchor="middle">50</text>
    <text x="284" y="110" text-anchor="middle">100</text><text x="384" y="110" text-anchor="middle">150</text>
  </svg>
  <p style="margin-top: 10pt">${REPORT.after} Low online buying is one more reason to reach
  the south through places and shops.</p>
  <div class="number">1</div>
</div>
<div class="page">
  <h2>3. Income statement</h2>
  <table class="account">
    <tr><th></th><th class="n">2024<br>£m</th><th class="n">2023<br>£m</th></tr>
    <tr><td>Revenue</td><td class="n">389.9</td><td class="n">364.3</td></tr>
    <tr><td>Administrative expenses</td><td class="n">(133.6)</td><td class="n">(106.3)</td></tr>
    <tr><td>Operating profit</td><td class="n">256.3</td><td class="n">258.0</td></tr>
    <tr class="gap"><td>Financial income</td><td class="n">2.6</td><td class="n">2.1</td></tr>
    <tr><td>Financial expenses</td><td class="n">(0.5)</td><td class="n">(0.4)</td></tr>
    <tr><td>Profit before tax</td><td class="n">258.4</td><td class="n">259.7</td></tr>
  </table>
  <p>The figures above are invented, as every figure in this report is.</p>
  <h2>4. Points of national law</h2>
  <table>
    <tr><th>Country</th><th>Point</th></tr>
    <tr><td>Germany</td><td>A packaging register entry before the first parcel, with no least
      quantity, and a representative for sellers without a branch in the country.</td></tr>
    <tr><td>Italy</td><td>A fee for pictures of state-owned heritage, even when copyright has ended.</td></tr>
    <tr><td>France</td><td>French in offers, packs and instructions.</td></tr>
  </table>
  <p>The last sentence of the report closes it.</p>
  <div class="number">2</div>
</div>
</body></html>`

/** A table longer than a window, whose columns have short names. */
export const TOWNS = {
  names: ["Town", "Size", "Known for"],
  rows: Array.from({ length: 36 }, (_, at) => [
    `${["Alder", "Birch", "Cedar", "Elm", "Hazel", "Linden"][at % 6]}${["ford", "ham", "ton", "wick", "bury", "dale"][Math.floor(at / 6)]}`,
    String(120 + at * 7),
    ["glass", "a mill by the river and the long bridge over it", "salt"][
      at % 3
    ],
  ]),
}
const towns = `<!doctype html><title>Towns</title><style>
  body { font: 12pt/1.6 sans-serif } table { border-collapse: collapse }
  th, td { text-align: left; vertical-align: top; padding: 2pt 24pt 2pt 0; max-width: 2.4in }
</style><h1>Towns</h1><table><tr>${TOWNS.names
  .map((name) => `<th>${name}</th>`)
  .join("")}</tr>${TOWNS.rows
  .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`)
  .join("")}</table><p>That is all of them.</p>`

/** Pages that lead to one another, as the slides of a deck do. */
const linked = `<!doctype html><title>Pages that lead on</title>
<style>section { break-after: page; font: 12pt/1.5 serif } .deep { margin-top: 5in }</style>
${Array.from(
  { length: 12 },
  (_, at) => `<section id="s${at + 1}"><h1>Part ${at + 1}</h1>
${
  at === 0
    ? `<p>The figures stand on <a href="#s7">a later page of this document</a>, and their
sources <a href="#deep">far down another</a>. <a href="#s3"><svg width="60" height="40"><rect width="60" height="40" fill="navy"/></svg></a></p>
<p>More is said <a href="https://example.com/more">on another site</a>, which is not this one.</p>`
    : at === 6
      ? `<p>This part leads <a href="#s10">to one after it</a>, and says no more than that.</p>`
      : ""
}
<p>${fill(6, at)}</p>${at === 8 ? `<p id="deep" class="deep">Here the sources are named.</p>` : ""}</section>`
).join("")}`

/** How many pages the book has, and where its chapters start. */
export const BOOK = { pages: 320, chapterEvery: 16 }

const book = () => {
  const pages = []
  for (let page = 0; page < BOOK.pages; page++) {
    const chapter = Math.floor(page / BOOK.chapterEvery) + 1
    pages.push(`<div class="page">
      <div class="head"><span>THE LONG BOOK</span><span>CHAPTER ${chapter}</span></div>
      <div class="column wide" style="top: 1in">
        ${page % BOOK.chapterEvery === 0 ? `<h1>Chapter ${chapter}</h1>` : ""}
        <p>This is page ${page + 1} of the long book. ${fill(5, page)}</p>
        <p>${fill(6, page + 1)}</p>
        <p>${fill(6, page + 2)}</p>
        <p>${fill(5, page + 3)}</p>
      </div>
      <div class="number">${page + 1}</div>
    </div>`)
  }
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<title>The Long Book</title><style>${STYLE}
  .wide { left: 1.25in; width: 6in; font-size: 11pt; }
  h1 { font-size: 18pt; margin: 0 0 12pt; }
</style><body>${pages.join("")}</body></html>`
}

/** How many chapters the novel has, and how each opens. */
export const NOVEL = {
  title: "The Long Novel",
  chapters: 12,
  opening: (chapter) => `This is chapter ${chapter} of the long novel.`,
  /** The chapter that has a picture, and the words that describe it. */
  pictured: 2,
  picture: "The lighthouse, seen from the shore",
}

// An EPUB of chapters in files of their own, named by a table of contents;
// the last two chapters share a file.
function novel() {
  const body = (chapter) =>
    `<h2 id="c${chapter}">Chapter ${chapter}</h2>
<p>${NOVEL.opening(chapter)} ${fill(4, chapter)}</p>
${chapter === NOVEL.pictured ? `<p><img src="images/lamp.png" alt="${NOVEL.picture}"/></p>` : ""}
${Array.from({ length: 28 }, (_, at) => `<p>${fill(5, chapter * 7 + at)}</p>`).join("\n")}`
  const page = (inner) => `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${NOVEL.title}</title></head><body>
${inner}
</body></html>`
  const files = Array.from({ length: NOVEL.chapters - 1 }, (_, at) => ({
    name: `chapter${at + 1}.xhtml`,
    chapters: at + 1 === NOVEL.chapters - 1 ? [at + 1, at + 2] : [at + 1],
  }))
  const points = files
    .flatMap((file) =>
      file.chapters.map(
        (chapter) =>
          `<navPoint id="n${chapter}" playOrder="${chapter}"><navLabel><text>Chapter ${chapter}</text></navLabel><content src="${file.name}#c${chapter}"/></navPoint>`
      )
    )
    .join("\n")
  return zipSync({
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
    "META-INF/container.xml": strToU8(
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    ),
    "content.opf": strToU8(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">reader-novel</dc:identifier><dc:title>${NOVEL.title}</dc:title><dc:creator>Reader Fixtures</dc:creator><dc:language>en</dc:language></metadata>
<manifest>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
${files.map((file, at) => `<item id="f${at}" href="${file.name}" media-type="application/xhtml+xml"/>`).join("\n")}
</manifest>
<spine toc="ncx">${files.map((_, at) => `<itemref idref="f${at}"/>`).join("")}</spine>
</package>`),
    "images/lamp.png": [
      new Uint8Array(readFileSync("./test/fixtures/import/lamp.png")),
      { level: 0 },
    ],
    "toc.ncx": strToU8(`<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head/><docTitle><text>${NOVEL.title}</text></docTitle>
<navMap>
${points}
</navMap></ncx>`),
    ...Object.fromEntries(
      files.map((file) => [
        file.name,
        strToU8(page(file.chapters.map(body).join("\n"))),
      ])
    ),
  })
}

/** A made-up CV: each entry's date and place stand at the right of its lines. */
const ENTRIES = [
  {
    title: "Harbour Trust, Records Officer",
    date: "2021 – now",
    place: "Leeds, UK",
    items: [
      "Kept the harbour's registers of 4,000 boats, from their first survey to the day each was sold",
      "Wrote the yearly report on moorings with two colleagues and presented it to the board in spring, together with the harbour master and the heads of both yards",
      "Moved the paper files into a database",
    ],
  },
  {
    title: "Northern Tide Tables, Editor",
    date: "2018 – 2021",
    place: "Remote",
    items: [
      "Checked the tide tables of eleven ports against the gauges",
      "Answered letters from readers",
    ],
  },
  {
    title: "Museum of Rope, Assistant",
    date: "2016 – 2018",
    place: "Hull, UK",
    items: [
      "Led tours of the ropewalk for schools, in groups of up to thirty",
      "Catalogued 600 knots",
    ],
  },
  {
    title: "Lamp Room, Volunteer",
    date: "2015",
    place: "Whitby, UK",
    items: ["Cleaned and lit the lamps on open days"],
  },
]

/** Everything the CV says, in the order it is read. */
export const CV = [
  "Mara Lindqvist",
  "York, UK | mara@example.com | example.com/mara",
  "EXPERIENCE",
  ...ENTRIES.flatMap(({ title, date, place, items: [first, ...rest] }) => [
    title,
    date,
    `● ${first}`,
    place,
    ...rest.map((item) => `● ${item}`),
  ]),
  "OTHER",
  "● Languages: English, Swedish",
  "● Interests: rowing, bell ringing",
].join(" ")

const item = (text, place = "") =>
  `<div class="row"><span class="dot">●</span><span class="text">${text}</span><span>${place}</span></div>`
const cv = `<!doctype html><title>CV</title><style>
  @page { size: 8.5in 11in; margin: 0.5in }
  body { margin: 0; font: 9pt/1.2 Arial, sans-serif }
  h1 { margin: 0; font-size: 16pt; text-align: center }
  h1 + p { margin: 0; text-align: center }
  h2 { margin: 6pt 0 2pt; font-size: 10pt; border-bottom: 1px solid }
  .row { display: flex; justify-content: space-between }
  .row > :last-child { white-space: nowrap }
  .dot { width: 18pt; padding-left: 5pt }
  .text { flex: 1; padding-right: 14pt }
  </style><h1>Mara Lindqvist</h1><p>York, UK | mara@example.com | example.com/mara</p>
  <h2>EXPERIENCE</h2>${ENTRIES.map(
    ({ title, date, place, items }) =>
      `<div class="row"><b>${title}</b><span>${date}</span></div>${items
        .map((text, index) => item(text, index === 0 ? place : ""))
        .join("")}`
  ).join("")}
  <h2>OTHER</h2>${item("Languages: English, Swedish")}${item("Interests: rowing, bell ringing")}`

async function make() {
  await mkdir(KEPT, { recursive: true })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 816, height: 1056 },
      deviceScaleFactor: 2,
    })
    const pdf = { width: "8.5in", height: "11in", printBackground: true }

    await page.setContent(paper, { waitUntil: "load" })
    await page.pdf({ ...pdf, path: join(KEPT, "paper.pdf") })
    // Its first page as a picture, as a photograph of a page is opened.
    await page
      .locator(".page")
      .first()
      .screenshot({ type: "png", path: join(KEPT, "page.png") })

    // The same pages as pictures, a little askew and grey, with no text in
    // the file at all.
    const pictures = []
    for (const [index, sheet] of (
      await page.locator(".page").all()
    ).entries()) {
      const picture = await sheet.screenshot({ type: "jpeg", quality: 72 })
      pictures.push(
        `<div class="page"><img style="transform: rotate(${index === 0 ? 0.5 : -0.4}deg) scale(0.985); filter: grayscale(1) contrast(0.92) brightness(0.97)" src="data:image/jpeg;base64,${picture.toString("base64")}"></div>`
      )
    }
    await page.setContent(
      `<!doctype html><style>@page { size: 8.5in 11in; margin: 0 } body { margin: 0 }
       .page { width: 8.5in; height: 11in; overflow: hidden; page-break-after: always; background: #f4f2ee }
       img { width: 100%; height: 100%; display: block }</style>${pictures.join("")}`,
      { waitUntil: "load" }
    )
    await page.pdf({ ...pdf, path: join(KEPT, "scan.pdf") })
    // The scan again with a line of real text stamped on each page, as a
    // library stamps the copies it lends.
    await page.evaluate(() => {
      for (const sheet of document.querySelectorAll(".page")) {
        const stamp = document.createElement("p")
        stamp.textContent =
          "This copy was made for a check and is not to be passed on."
        stamp.style.cssText =
          "position:absolute;left:0.5in;bottom:0.15in;margin:0;font:7pt sans-serif"
        sheet.style.position = "relative"
        sheet.append(stamp)
      }
    })
    await page.pdf({ ...pdf, path: join(KEPT, "stamped.pdf") })

    await page.setContent(report, { waitUntil: "load" })
    await page.pdf({
      width: "8.27in",
      height: "11.69in",
      printBackground: true,
      path: join(KEPT, "report.pdf"),
    })

    // A page printed from a file that has no title of its own: the browser
    // writes the file's name in as the PDF's title.
    await page.setContent(
      `<!doctype html><title>preview.html</title><p>${fill(4)}</p>`,
      { waitUntil: "load" }
    )
    await page.pdf({ ...pdf, path: join(KEPT, "quarterly-notes.pdf") })

    await page.setContent(linked, { waitUntil: "load" })
    await page.pdf({ ...pdf, path: join(KEPT, "links.pdf") })

    // Without the structure of its page, as macOS writes a PDF.
    await page.setContent(cv, { waitUntil: "load" })
    await page.pdf({ ...pdf, path: join(KEPT, "cv.pdf"), tagged: false })

    await page.setContent(towns, { waitUntil: "load" })
    await page.pdf({ ...pdf, path: join(KEPT, "towns.pdf"), tagged: true })
    // The same table as text.
    await writeFile(
      join(KEPT, "towns.md"),
      `# Towns\n\n${[TOWNS.names, TOWNS.names.map(() => "---"), ...TOWNS.rows]
        .map((row) => `| ${row.join(" | ")} |`)
        .join("\n")}\n\nThat is all of them.\n`
    )

    await page.setContent(book(), { waitUntil: "load" })
    await page.pdf({
      ...pdf,
      path: join(KEPT, "book.pdf"),
      outline: true,
      tagged: true,
    })
    // What is not a PDF at all, though it is named as one.
    await writeFile(join(KEPT, "broken.pdf"), "%PDF-1.7\nThis is not a PDF.\n")
    await writeFile(join(KEPT, "novel.epub"), novel())
    await cp("./test/fixtures/import/", KEPT, { recursive: true })
    await writeFile(join(KEPT, "version"), String(VERSION))
  } finally {
    await browser.close()
  }
}

/** The folder the fixtures are in, made first if they are not there yet. */
export async function fixtures() {
  const version = join(KEPT, "version")
  const made =
    existsSync(version) && readFileSync(version, "utf8") === String(VERSION)
  if (!made) {
    await make()
  }
  return KEPT
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(await fixtures())
}
