// PDFs, from the build (pnpm build first): a paper in two columns is opened
// from the library and read in the order of its columns, without its running
// heads, page numbers, chart, table and footnote; a click reads from a
// sentence, with the sentence and the word lit up on the page, and the
// reading goes on to the next page and is kept; the pages, the zoom and the
// settings work; a scan with no text in it is recognised and read; a long
// book opens at once and draws only the pages in sight; a PDF is removed with
// all that was kept of it. LAYOUT=geometry reads the pages without the
// layout model. Nothing it plays is heard.
//   node test/pdf.mjs          ENGINE=webkit or firefox for those
import { join } from "node:path"

import { serve } from "../tools/serve.mjs"
import { BOOK, fixtures, PAPER, REPORT } from "./fixtures.mjs"
import { open } from "./voices.mjs"

const layout = process.env.LAYOUT ?? "model"
const files = await fixtures()
const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const { context, page, errors } = await open({
  settings: {
    pageLayout: layout,
    voice: { model: "kitten-nano", voice: "eleanor" },
  },
})
// Every address the page asks for that is not its own.
const elsewhere = []
page.on("request", (request) => {
  const url = new URL(request.url())
  if (url.origin !== new URL(base).origin && url.protocol !== "blob:") {
    elsewhere.push(url.href)
  }
})

function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}
const check = (ok, message) =>
  ok ? console.log(`ok  ${message}`) : fail(message)
const button = (name) => page.getByRole("button", { name })
const view = page.getByLabel("Document", { exact: true })
const library = page.getByRole("list", { name: "Texts" })
const LONG = 600_000

/** The words laid over a page, in the order they are read. */
const wordsOf = (index) =>
  page.evaluate(
    (at) =>
      [
        ...document.querySelectorAll(
          `[data-page="${at}"] .pdf-words span[data-at]`
        ),
      ]
        .map((span) => span.textContent)
        .join(" ")
        // A word cut by the end of its line, as it is read.
        .replace(/(\p{L}{2})- (?=\p{Ll})/gu, "$1"),
    index
  )
const hasWords = (index, count = 40) =>
  page.waitForFunction(
    ([at, least]) =>
      document.querySelectorAll(`[data-page="${at}"] .pdf-words span[data-at]`)
        .length >= least,
    [index, count],
    { timeout: LONG }
  )
/** Opens a file from the library, as the reader would pick it. */
async function pick(name) {
  await page.goto(`${base}/app/`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "Library" }).waitFor()
  await page.locator('input[type="file"]').setInputFiles(join(files, name))
}
/** Whether a highlight is lit, and lies within the page it is on. */
const lit = (name) =>
  page.evaluate((highlight) => {
    const range = CSS.highlights?.get(highlight)?.values().next().value
    if (range === undefined) {
      return null
    }
    const box = range.getBoundingClientRect()
    const sheet = range.startContainer.parentElement
      ?.closest("[data-page]")
      ?.getBoundingClientRect()
    return {
      text: range.cloneContents().textContent,
      page: Number(
        range.startContainer.parentElement?.closest("[data-page]")?.dataset.page
      ),
      inPage:
        sheet !== undefined &&
        box.left >= sheet.left - 1 &&
        box.right <= sheet.right + 1 &&
        box.top >= sheet.top - 1 &&
        box.bottom <= sheet.bottom + 1,
      inSight: box.top > 40 && box.bottom < innerHeight,
      height: box.height,
    }
  }, name)
// A browser without the highlights still reads; it lights nothing up.
const highlights = await page.evaluate(() => "highlights" in CSS)

// A PDF is opened from the library, and gets an address of its own.
await pick("paper.pdf")
await view.waitFor()
await page.locator('[data-page="0"] canvas').waitFor({ timeout: LONG })
await page.waitForFunction(() => /^\/app\/text\/\d+$/.test(location.pathname))
const address = new URL(page.url()).pathname
check(
  (await page.locator("[data-page]").count()) === 2 &&
    (await button("Page 1 of 2").count()) === 1,
  `a PDF opens from the library at an address of its own (${address})`
)
check(
  (await page.title()) === `${PAPER.title} · Reader`,
  "it is named by the title its file gives"
)

// Its text is read in the order of its columns, without what is not text.
await hasWords(0)
const first = await wordsOf(0)
const order = [
  PAPER.title,
  PAPER.abstract,
  PAPER.left[0],
  PAPER.left[1].slice(0, 40),
  PAPER.right[0],
  PAPER.right[1],
].map((part) => first.indexOf(part))
check(
  order.every((at, i) => at !== -1 && (i === 0 || at > order[i - 1])),
  `the title, the abstract, the left column and the right are read in that order (${order.join(" ")})`
)
check(
  !first.includes(PAPER.head) && !/\b1$/.test(first.trim()),
  "the running head and the page's number are not read"
)
check(first.includes(PAPER.caption), "a caption is read")
check(
  !first.includes(PAPER.footnote),
  "a footnote is not, until it is asked for"
)
// Geometry alone cannot tell the words of a chart from the text around it.
if (layout === "model") {
  check(
    first.includes("goes on at the top of the next one"),
    "a sentence cut by the end of a column is read whole, around the chart"
  )
  check(
    !first.includes(PAPER.chartLabel),
    "the words inside a chart are not read"
  )
}
check(
  first.includes("Characteristically") && first.includes("extraordinarily"),
  "a word cut by the end of its line is whole"
)

// Pointing at a sentence lights it up, and a click reads from it.
const word = page
  .locator('[data-page="0"] .pdf-words span', { hasText: "listens" })
  .first()
const at = await word.boundingBox()
await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
if (highlights) {
  await page.waitForFunction(() => CSS.highlights.get("reader-hover")?.size > 0)
  const hovered = await lit("reader-hover")
  check(
    hovered.text.includes("A reader who listens cannot glance back") &&
      !hovered.text.includes(PAPER.left[0]) &&
      hovered.inPage,
    `pointing at a sentence lights up that sentence on the page (${hovered.text.slice(0, 40)})`
  )
}
await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
await page.waitForFunction(() => window.pieces.length > 0, null, {
  timeout: LONG,
})
if (highlights) {
  await page.waitForFunction(
    () => CSS.highlights.get("reader-word")?.size > 0,
    null,
    { timeout: LONG }
  )
  const spoken = await lit("reader-word")
  const sentence = await lit("reader-sentence")
  check(
    spoken.page === 0 && spoken.inPage && spoken.height > 4,
    `the word being heard is lit up where it is printed (${spoken.text})`
  )
  check(
    sentence.text.includes("A reader who listens") && sentence.inPage,
    "and the sentence around it"
  )
}
check(
  (await page.locator("output").getByText("Page 1 of 2").count()) === 1,
  "the bar says which page is read"
)

// The reading goes on to the next page, and the view follows it there.
for (let i = 0; i < 12; i++) {
  await page.keyboard.press(".")
}
await page.locator("output").getByText("Page 2 of 2").waitFor({ timeout: LONG })
if (highlights) {
  await page.waitForFunction(
    () => {
      const range = CSS.highlights.get("reader-word")?.values().next().value
      return (
        range?.startContainer.parentElement?.closest("[data-page]")?.dataset
          .page === "1"
      )
    },
    null,
    { timeout: LONG }
  )
  const spoken = await lit("reader-word")
  check(
    spoken.inPage && spoken.inSight,
    `the reading goes on to the next page, and the view follows it (${spoken.text})`
  )
} else {
  check(true, "the reading goes on to the next page")
}
check(
  (await button("Page 2 of 2").count()) === 1,
  "the header says the page in sight"
)

// Where it stopped is kept, and it goes on from there after a reload.
await page.keyboard.press("Escape")
await button("Continue").waitFor()
await page.waitForTimeout(600)
await page.reload({ waitUntil: "load" })
await view.waitFor()
await button("Continue").waitFor({ timeout: LONG })
await button("Page 2 of 2").waitFor()
check(true, "a PDF comes back with the page, at the page it was read to")
await page.evaluate(() => {
  window.pieces.length = 0
})
await button("Continue").click()
await page.locator("output").getByText("Page 2 of 2").waitFor({ timeout: LONG })
await page.waitForFunction(() => window.pieces.length > 0, null, {
  timeout: LONG,
})
check(true, "and its reading goes on from there")
await button("Stop").click()
// To its end, where the reading stops by itself.
await hasWords(1)
const closing = page
  .locator('[data-page="1"] .pdf-words span', { hasText: "closes" })
  .first()
await closing.click()
await button("Read aloud").waitFor({ timeout: LONG })
check(true, "a reading that reaches the end of the last page ends")
for (let i = 0; i < 12; i++) {
  await page.keyboard.press(",")
}
for (let i = 0; i < 2; i++) {
  await page.keyboard.press(".")
}

// A selection is read alone.
await page.evaluate(() => {
  const spans = [
    ...document.querySelectorAll('[data-page="1"] .pdf-words span[data-at]'),
  ]
  const from = spans.findIndex((span) => span.textContent === "Whoever")
  const range = new Range()
  range.setStart(spans[from].firstChild, 0)
  range.setEnd(spans[from + 2].firstChild, spans[from + 2].textContent.length)
  const selection = getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
})
await button(/^Read selection/).waitFor()
await page.evaluate(() => {
  window.pieces.length = 0
})
await page.keyboard.press("Enter")
await button("Read aloud").waitFor({ timeout: LONG })
const selected = await page.evaluate(() =>
  window.pieces.reduce((sum, piece) => sum + piece.seconds, 0)
)
check(
  selected > 0.3 && selected < 4,
  `a selection is read alone (${selected.toFixed(1)} s)`
)

// The pages are gone to by number, and drawn larger and smaller.
await view.focus()
await page.keyboard.press("g")
await page.getByLabel("Page", { exact: true }).fill("1")
await page.keyboard.press("Enter")
await button("Page 1 of 2").waitFor()
check(true, "G goes to a page by its number")
const widthOf = () =>
  page.evaluate(
    () =>
      document.querySelector('[data-page="0"]').getBoundingClientRect().width
  )
const fitted = await widthOf()
await page.keyboard.press("=")
await page.waitForFunction(
  (before) =>
    document.querySelector('[data-page="0"]').getBoundingClientRect().width >
    before * 1.2,
  fitted
)
const larger = await widthOf()
const still = await page.evaluate(() => {
  const span = [
    ...document.querySelectorAll('[data-page="0"] .pdf-words span[data-at]'),
  ].find((each) => each.textContent === "Listening")
  const box = span.getBoundingClientRect()
  const sheet = span.closest("[data-page]").getBoundingClientRect()
  return (box.left - sheet.left) / sheet.width
})
await page.keyboard.press("-")
await page.waitForFunction(
  (before) =>
    Math.abs(
      document.querySelector('[data-page="0"]').getBoundingClientRect().width -
        before
    ) < 1,
  fitted
)
check(
  larger > fitted * 1.2 && still > 0.2 && still < 0.4,
  `the pages are drawn larger and smaller, their words still in place (${Math.round(fitted)} to ${Math.round(larger)} px)`
)

// The settings say what of a PDF is read.
await page.keyboard.press("s")
await page.getByRole("heading", { name: "Settings" }).waitFor()
await page.getByRole("switch", { name: "Read footnotes" }).click()
await page.getByRole("switch", { name: "Read captions" }).click()
await page.keyboard.press("Escape")
await view.waitFor()
await page.waitForFunction(
  (footnote) =>
    [...document.querySelectorAll('[data-page="0"] .pdf-words span[data-at]')]
      .map((span) => span.textContent)
      .join(" ")
      .includes(footnote),
  PAPER.footnote,
  { timeout: LONG }
)
check(
  !(await wordsOf(0)).includes(PAPER.caption),
  "the settings say whether footnotes and captions are read"
)
await page.keyboard.press("s")
await page.getByRole("switch", { name: "Read footnotes" }).click()
await page.getByRole("switch", { name: "Read captions" }).click()
if (layout === "model") {
  const kept = page.getByText("Page recognition")
  await kept.waitFor()
  check(true, "the settings list the page models among what is kept")
}
await page.keyboard.press("Escape")
await view.waitFor()

// The library lists it as a PDF, with how far it was read.
await page.keyboard.press("l")
await page.getByRole("heading", { name: "Library" }).waitFor()
await library.getByText(PAPER.title).waitFor()
check(
  (await library.getByText("PDF, 2 pages").count()) === 1 &&
    (await library.getByText(PAPER.title).count()) === 1,
  "the library lists a PDF by its title, with its pages"
)

// A scan, which has no text in its file, is recognised and read.
await pick("scan.pdf")
await view.waitFor()
await hasWords(0, 200)
const scanned = await wordsOf(0)
const expected = [
  PAPER.title,
  PAPER.abstract,
  PAPER.left[0],
  PAPER.right[0],
  PAPER.right[1],
]
  .join(" ")
  .split(" ")
const found = expected.filter((each) => scanned.includes(each)).length
check(
  found / expected.length > 0.9,
  `a scan is recognised (${found} of ${expected.length} words looked for)`
)
const scanOrder = [PAPER.title, PAPER.left[0], PAPER.right[0]].map((part) =>
  scanned.indexOf(part.slice(0, 30))
)
check(
  scanOrder.every(
    (each, i) => each !== -1 && (i === 0 || each > scanOrder[i - 1])
  ),
  `and read in the order of its columns (${scanOrder.join(" ")})`
)
check(!scanned.includes(PAPER.head), "without its running head")
await page.evaluate(() => {
  window.pieces.length = 0
})
const scanWord = page
  .locator('[data-page="0"] .pdf-words span', { hasText: "listens" })
  .first()
await scanWord.click()
await page.waitForFunction(() => window.pieces.length > 0, null, {
  timeout: LONG,
})
if (highlights) {
  await page.waitForFunction(
    () => CSS.highlights.get("reader-word")?.size > 0,
    null,
    { timeout: LONG }
  )
  const spoken = await lit("reader-word")
  check(
    spoken.inPage && spoken.height > 4,
    `a click on a scan reads from there, the word lit up on the picture (${spoken.text})`
  )
}
await page.keyboard.press("Escape")

// A scan with a line of text stamped on it is recognised all the same.
await pick("stamped.pdf")
await view.waitFor()
await hasWords(0, 200)
check(
  (await wordsOf(0)).includes(PAPER.left[0]),
  "a scan with a line of text stamped on it is recognised all the same"
)

// A long book opens at once, and only the pages in sight are drawn.
const began = Date.now()
await pick("book.pdf")
await page.locator('[data-page="0"] canvas').waitFor({ timeout: LONG })
const opened = Date.now() - began
await hasWords(0)
check(
  opened < 5000 &&
    (await page.locator("[data-page]").count()) === BOOK.pages &&
    (await page.locator("[data-page] canvas").count()) <= 6,
  `a book of ${BOOK.pages} pages opens in ${opened} ms, with only the pages in sight drawn`
)
const book = await wordsOf(0)
check(
  book.includes("This is page 1 of the long book.") &&
    !book.includes("THE LONG BOOK"),
  "its pages are read without their running heads"
)
// Its table of contents leads to a chapter.
await view.focus()
await page.keyboard.press("g")
const contents = page.getByRole("list", { name: "Contents" })
await contents.getByRole("button", { name: "Chapter 12", exact: true }).click()
const chapter = 11 * BOOK.chapterEvery
await button(`Page ${chapter + 1} of ${BOOK.pages}`).waitFor()
const turned = Date.now()
await hasWords(chapter)
check(
  (await wordsOf(chapter)).includes(
    `This is page ${chapter + 1} of the long book.`
  ) && (await page.locator("[data-page] canvas").count()) <= 6,
  `its table of contents leads to a chapter, whose page is read ${Date.now() - turned} ms later`
)

// A file that is no PDF says so, and the library stays.
await pick("broken.pdf")
await page.getByRole("alert").waitFor()
check(
  (await page.getByRole("alert").innerText()).includes("could not be opened"),
  "a file that is not a PDF says so"
)

// A report's tables are read row by row, each cell after the name of its
// column, though no rule is drawn around their cells, and its chart is left
// out, with the layout model and without it.
await pick("report.pdf")
await view.waitFor()
await hasWords(0)
const report = await wordsOf(0)
const rows = REPORT.rows.map((row) => report.indexOf(row))
check(
  rows.every((place, i) => place !== -1 && (i === 0 || place > rows[i - 1])),
  `a table with no rules is read row by row, each cell after its column's name (${rows.join(" ")})`
)
check(
  report.includes(REPORT.caption) &&
    report.includes(REPORT.after) &&
    !report.includes(REPORT.chartLabel) &&
    !/\b50 100 150\b/.test(report),
  "its chart is left out, labels and axis, and its caption is read"
)
check(
  report.includes("2025 [7]") && !/row\. 2\b/.test(report),
  "a number in brackets stays on the page, and a raised one is not laid over it"
)
await page
  .locator('[data-page="1"]')
  .evaluate((sheet) => sheet.scrollIntoView())
await hasWords(1)
const second = await wordsOf(1)
check(
  REPORT.account.every((row) => second.includes(row)),
  "the lines of an account are rows of their own, under names of two lines"
)
check(
  REPORT.pairs.every((pair) => second.includes(pair)),
  "a table of two columns is read as a name and what is said of it"
)
// WebKit reports a load cut short by a new address as an error.
await page.waitForLoadState("networkidle")

// A PDF whose title is the name of the file a browser printed it from is
// named by its own file, when it is opened and where it was kept before.
await pick("quarterly-notes.pdf")
await view.waitFor()
await hasWords(0)
check(
  (await page.title()) === "quarterly-notes · Reader",
  `a title that is a file's name gives way to the PDF's own name (${await page.title()})`
)
await page.waitForLoadState("networkidle")
await page.evaluate(
  () =>
    new Promise((resolve) => {
      const request = indexedDB.open("reader")
      request.onsuccess = () => {
        const db = request.result
        const entries = db
          .transaction(["entries"], "readwrite")
          .objectStore("entries")
        const all = entries.getAll()
        all.onsuccess = () => {
          const entry = all.result.find(
            (each) => each.title === "quarterly-notes"
          )
          entries.put({ ...entry, title: "preview.html" }).onsuccess = () => {
            db.close()
            resolve()
          }
        }
      }
    })
)
await page.goto(`${base}/app/`, { waitUntil: "load" })
await page.getByRole("heading", { name: "Library" }).waitFor()
await library.getByRole("button", { name: /^Remove quarterly-notes/ }).waitFor()
check(
  (await library.getByText("preview.html").count()) === 0,
  "one kept under such a title before is named anew"
)

// A PDF is removed with all that was kept of it.
const keptOf = () =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open("reader")
        request.onsuccess = () => {
          const db = request.result
          const transaction = db.transaction(["files", "pages"])
          const kept = transaction.objectStore("files").count()
          const pages = transaction.objectStore("pages").count()
          transaction.oncomplete = () => {
            resolve({ files: kept.result, pages: pages.result })
            db.close()
          }
        }
      })
  )
const before = await keptOf()
for (const name of [
  "quarterly-notes",
  REPORT.title,
  "The Long Book",
  "stamped",
  "scan",
  PAPER.title,
]) {
  await library
    .getByRole("button", { name: new RegExp(`^Remove ${name}`) })
    .click()
  await library.getByRole("button", { name: "Remove", exact: true }).click()
}
await page.getByText("Books, documents, web pages").waitFor()
const after = await keptOf()
check(
  before.files === 6 &&
    before.pages > 3 &&
    after.files === 0 &&
    after.pages === 0,
  `a PDF is removed with its file and its pages (${before.files} files and ${before.pages} pages before)`
)

// The models come from Hugging Face, which the check's own server stands in
// for; nothing else is asked of any other.
check(
  elsewhere.length === 0,
  `nothing is asked of another server (${elsewhere.slice(0, 3).join(" ")})`
)

check(errors.length === 0, `no errors (${errors.join(" | ").slice(0, 400)})`)
await context.close()
own?.close()
