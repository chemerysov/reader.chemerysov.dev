// Files of other kinds than PDF, from the build (pnpm build first): a long
// EPUB opens as a book, with its contents, one section shown at a time and
// the reading going on from one to the next; it is kept and found again where
// it was read to. A short document of every kind Reader opens becomes a
// text; a book locked by its seller says so; a picture of a page is read as
// a scan is. Nothing it plays is heard.
//   node test/import.mjs          ENGINE=webkit or firefox for those
import { join } from "node:path"

import { serve } from "../tools/serve.mjs"
import { fixtures, NOVEL, PAPER } from "./fixtures.mjs"
import { open } from "./voices.mjs"

const files = await fixtures()
const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const { context, page, errors } = await open({
  settings: { voice: { model: "kitten-nano", voice: "eleanor" } },
})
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
const view = page.getByLabel("Text", { exact: true })
const library = page.getByRole("list", { name: "Texts" })
const LONG = 600_000

/** Opens a file from the library, as the reader would pick it. */
async function pick(name) {
  // Not while the page still loads its workers: a browser reports what a
  // new address cuts short as an error.
  await page.waitForLoadState("networkidle")
  await page.goto(`${base}/app/`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "Library" }).waitFor()
  await page.locator('input[type="file"]').setInputFiles(join(files, name))
}
const shows = (words) =>
  view.getByText(words).first().waitFor({ timeout: LONG })
const highlights = await page.evaluate(() => "highlights" in CSS)
const litText = (name) =>
  page.evaluate(
    (highlight) =>
      CSS.highlights?.get(highlight)?.values().next().value?.cloneContents()
        .textContent ?? null,
    name
  )

// A long book opens as a book, at an address of its own.
const began = Date.now()
await pick("novel.epub")
await shows(NOVEL.opening(1))
const took = Date.now() - began
await page.waitForFunction(() => /^\/app\/text\/\d+$/.test(location.pathname))
const address = new URL(page.url()).pathname
check(
  (await page.title()) === `${NOVEL.title} · Reader` &&
    (await button("Contents").count()) === 1 &&
    (await button("Edit text").count()) === 0,
  `a long EPUB opens as a book, ${took} ms after it was picked (${address})`
)
check(
  (await view.getByText(NOVEL.opening(2)).count()) === 0,
  "only its first section is shown"
)

// Its contents lead to any part of it.
await page.keyboard.press("g")
const contents = page.getByRole("list", { name: "Contents" })
await contents.waitFor()
check(
  (await contents.getByRole("button").count()) === NOVEL.chapters,
  "G opens its contents, with every chapter"
)
await contents.getByRole("button", { name: "Chapter 5", exact: true }).click()
await shows(NOVEL.opening(5))
check(
  (await view.evaluate((element) => element.scrollTop)) === 0 &&
    (await view.getByText(NOVEL.opening(1)).count()) === 0,
  "an entry of the contents shows that section from its top"
)
// The last two chapters are in one file of the book, and still two sections.
await page.keyboard.press("g")
await contents.getByRole("button", { name: "Chapter 12", exact: true }).click()
await shows(NOVEL.opening(12))
check(
  (await view.getByText(NOVEL.opening(11)).count()) === 0,
  "two chapters in one file of the book are two sections"
)
await view.getByRole("button", { name: "Chapter 11" }).click()
await shows(NOVEL.opening(11))
await view.getByRole("button", { name: "Chapter 12" }).click()
await shows(NOVEL.opening(12))
check(
  true,
  "the links under a section lead to the one before and the one after"
)

// A click reads from a sentence, and the reading goes on into the next
// section, which is then shown.
await page.keyboard.press("g")
await contents.getByRole("button", { name: "Chapter 3", exact: true }).click()
await shows(NOVEL.opening(3))
// From its last paragraph, which is clear of the bar once the view is at
// its end.
await view.evaluate((element) => {
  element.scrollTop = element.scrollHeight
})
const box = await view.locator("p").last().boundingBox()
await page.mouse.click(box.x + 40, box.y + 8)
await button("Pause").waitFor({ timeout: 60_000 })
await page.waitForFunction(() => window.pieces.length > 0, null, {
  timeout: LONG,
})
check(
  (await page.locator("output").getByText("Part 3 of 12").count()) === 1,
  "a click reads from there, and the bar says which part is read"
)
if (highlights) {
  await page.waitForFunction(
    () => CSS.highlights.get("reader-word")?.size > 0,
    null,
    { timeout: LONG }
  )
  check(
    (await litText("reader-sentence")) !== null,
    `the sentence and the word being heard are lit up (${await litText("reader-word")})`
  )
}
for (let press = 0; press < 12; press++) {
  await page.keyboard.press(".")
}
await page
  .locator("output")
  .getByText("Part 4 of 12")
  .waitFor({ timeout: LONG })
await shows(NOVEL.opening(4))
if (highlights) {
  await page.waitForFunction(
    (opening) =>
      opening.includes(
        CSS.highlights
          .get("reader-sentence")
          ?.values()
          .next()
          .value?.cloneContents().textContent ?? "-"
      ),
    NOVEL.opening(4),
    { timeout: LONG }
  )
}
check(
  (await view.getByText(NOVEL.opening(3)).count()) === 0,
  "the reading goes on into the next section, which takes the place of the one read"
)
// Another section is looked at while the reading goes on; Follow reading
// comes back to it.
await page.keyboard.press("g")
await contents.getByRole("button", { name: "Chapter 9", exact: true }).click()
await shows(NOVEL.opening(9))
await button("Follow reading").click()
await shows(NOVEL.opening(4))
check(true, "Follow reading comes back from another section to the one read")
await page.keyboard.press("Escape")
await button("Continue").waitFor()

// It is kept, and opens again where the reading stopped.
await page.keyboard.press("l")
await page.getByRole("heading", { name: "Library" }).waitFor()
const row = library.getByRole("listitem").filter({ hasText: NOVEL.title })
check(
  (await row.getByText("Reader Fixtures, 12 parts").count()) === 1,
  "the library lists it with its author and its parts"
)
await page.goto(`${base}${address}`, { waitUntil: "load" })
await shows(NOVEL.opening(4))
check(true, "it opens again at the section the reading stopped in")

// A short document of each kind becomes a text.
const KINDS = [
  ["lamp.epub", "ninety-four steps"],
  ["lamp-epub2.epub", "ninety-four steps"],
  ["lamp.mobi", "ninety-four steps"],
  ["lamp.fb2", "ninety-four steps"],
  ["lamp.fb2.zip", "ninety-four steps"],
  ["lamp.docx", "ninety-four steps"],
  ["lamp.doc", "ninety-four steps"],
  ["lamp.odt", "ninety-four steps"],
  ["lamp.rtf", "ninety-four steps"],
  ["lamp-textedit.rtf", "ninety-four steps"],
  ["lamp-textedit.webarchive", "ninety-four steps"],
  ["source.html", "ninety-four steps"],
  ["lamp.mhtml", "ninety-four steps"],
  ["lamp.eml", "ninety-four steps"],
  ["lamp.srt", "ninety-four steps"],
  ["lamp.pptx", "A tin of oil"],
  ["lamp.odp", "A tin of oil"],
  ["lamp-1251.txt", "Щовечора вона піднімалася"],
  ["lamp-koi8.txt", "Щовечора вона піднімалася"],
  ["lamp-utf16.txt", "Щовечора вона піднімалася"],
  ["lamp-1252.txt", "était allumé"],
]
const opened = []
for (const [name, words] of KINDS) {
  await pick(name)
  try {
    await view.getByText(words).first().waitFor({ timeout: 15_000 })
    opened.push(name)
  } catch {
    fail(`${name} did not open as a text with "${words}"`)
  }
}
check(
  opened.length === KINDS.length,
  `${opened.length} kinds of file open as texts`
)
// A text made from a document is a text like any other.
await pick("lamp.docx")
await shows("ninety-four steps")
check(
  (await view.locator("h1", { hasText: "The Lamp Room" }).count()) === 1 &&
    (await view.locator("li").count()) >= 8 &&
    (await view.locator("table").count()) === 1 &&
    (await view.locator("a[href='https://example.com/harbour']").count()) ===
      1 &&
    (await button("Edit text").count()) === 1,
  "a document keeps its headings, lists, table and links, and can be edited"
)

// A book locked by its seller says so.
await pick("locked.epub")
await page.getByRole("alert").waitFor()
check(
  (await page.getByRole("alert").innerText()).includes("copy-protected"),
  "a locked book says why it cannot be opened"
)

// A picture of a page is read as a scanned page is.
await pick("page.png")
const sheet = page.getByLabel("Document", { exact: true })
await sheet.waitFor({ timeout: LONG })
await page.waitForFunction(
  () =>
    document.querySelectorAll('[data-page="0"] .pdf-words span[data-at]')
      .length > 40,
  null,
  { timeout: LONG }
)
const recognised = await page.evaluate(() =>
  [...document.querySelectorAll('[data-page="0"] .pdf-words span[data-at]')]
    .map((span) => span.textContent)
    .join(" ")
)
check(
  recognised.includes(PAPER.title) &&
    (await button("Page 1 of 1").count()) === 1,
  "a picture of a page is recognised and read as a page"
)

// A book is removed with its sections.
const kept = () =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open("reader")
        request.onsuccess = () => {
          const db = request.result
          const count = db.transaction("books").objectStore("books").count()
          count.onsuccess = () => {
            resolve(count.result)
            db.close()
          }
        }
      })
  )
await page.keyboard.press("l")
await page.getByRole("heading", { name: "Library" }).waitFor()
const before = await kept()
await library
  .getByRole("button", { name: new RegExp(`^Remove ${NOVEL.title}`) })
  .click()
await library.getByRole("button", { name: "Remove", exact: true }).click()
await row.waitFor({ state: "detached" })
check(
  before === 1 && (await kept()) === 0,
  "a book is removed with its sections"
)

// Only the models, which the check's own server stands in for, come from
// anywhere else.
check(
  elsewhere.length === 0,
  `nothing is asked of another server (${elsewhere.slice(0, 3).join(" ")})`
)
check(errors.length === 0, `no errors (${errors.join(" | ").slice(0, 400)})`)
await context.close()
own?.close()
