// Selecting and copying in a PDF, from the build (pnpm build first): each
// line of a selection is painted as one stretch, none over another; lines
// are copied with a space between them, a word cut in two whole, paragraphs
// apart and a table in its columns; a drag over the white of a page stays by
// the pointer. A link pressed with Command or Control opens a tab.
//   node test/copy.mjs          ENGINE=webkit or firefox for those
//   SHOTS=1                     also pictures, in ./test/shots/
import { join } from "node:path"

import { serve } from "../tools/serve.mjs"
import { fixtures } from "./fixtures.mjs"
import { open } from "./voices.mjs"

const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const engine = process.env.ENGINE ?? "chromium"
const files = await fixtures()
// The pages are told apart by geometry, which needs no model.
const { context, page, errors } = await open({
  settings: { pageLayout: "geometry" },
})
page.setDefaultTimeout(15_000)
// What a copy hands over, read from the event itself: not every browser lets
// a script read the clipboard.
await context.addInitScript(() => {
  window.addEventListener("copy", (event) => {
    window.copied = event.clipboardData.getData("text/plain")
  })
})

function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}
const check = (ok, message) =>
  ok ? console.log(`ok  ${message}`) : fail(message)

async function pick(name) {
  await page.goto(`${base}/app/`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "Library" }).waitFor()
  await page.locator('input[type="file"]').setInputFiles(join(files, name))
  await page.locator('[data-page="0"] canvas').waitFor()
  await page.waitForFunction(
    () => document.querySelectorAll(".pdf-words span[data-at]").length > 40
  )
}
/** A place on the page: a share of the way across the nth such word. */
const at = async (word, share, nth = 0) => {
  const box = await page
    .locator(".pdf-words > span:not([data-echo])")
    .filter({ hasText: new RegExp(`^${word}$`) })
    .nth(nth)
    .boundingBox()
  return [box.x + box.width * share, box.y + box.height / 2]
}
async function drag(from, to) {
  // A press on what is selected would carry it off.
  await page.evaluate(() => getSelection().removeAllRanges())
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(from[0] + 12, from[1] + 3, { steps: 3 })
  await page.mouse.move(...to, { steps: 8 })
  await page.waitForTimeout(150)
  await page.mouse.up()
  await page.waitForTimeout(150)
}
async function copy() {
  await page.evaluate(() => (window.copied = null))
  await page.keyboard.press("ControlOrMeta+c")
  return page.evaluate(() => window.copied)
}
const bands = () =>
  page.evaluate(() =>
    [...document.querySelectorAll(".pdf-selection > div")].map((band) => {
      const { left, top, right, bottom } = band.getBoundingClientRect()
      return { left, top, right, bottom }
    })
  )
const shot = async (name) => {
  if (process.env.SHOTS) {
    await page.screenshot({ path: `test/shots/${name}-${engine}.png` })
  }
}

await pick("paper.pdf")
await drag(await at("This", 0.1), await at("undo\\.", 0.99))
const text = await copy()
check(
  text?.startsWith(
    "This paper was written to be read aloud by a machine that"
  ) &&
    text.includes("Sentences of ordinary length follow one another") &&
    text.endsWith("which the reader must undo.") &&
    !text.includes("\n"),
  `lines are copied with a space between them, and cut words whole (${text?.slice(40, 130)})`
)
const lines = await bands()
const over = lines.some((a, i) =>
  lines.some(
    (b, j) =>
      j > i &&
      a.left < b.right - 1 &&
      b.left < a.right - 1 &&
      a.top < b.bottom - 4 &&
      b.top < a.bottom - 4
  )
)
check(
  lines.length === 8 && !over,
  `each line is painted once, none over another (${lines.length} lines)`
)
await shot("copy-lines")
await page.evaluate(() => (window.copied = null))
await page.getByRole("button", { name: /^Copy/ }).click()
check(
  (await page.evaluate(() => window.copied)) === (await copy()),
  "the Copy button copies the same as the keyboard"
)
await drag(await at("This", 0.1), await at("Introduction", 0.99))
check(
  (await copy())?.endsWith("must undo.\n\n1. Introduction"),
  "paragraphs are copied apart"
)
await page.mouse.click(...(await at("Listening", 0.5)))
await page.waitForTimeout(150)
check((await bands()).length === 0, "nothing stays painted once it is let go")

// The end of a drag stays by the pointer over the white of the page.
await pick("report.pdf")
const [right, line] = await at("one\\.", 1)
await drag(await at("Buyers", 0.1), [right + 60, line])
const white = await copy()
check(
  white ===
    "Buyers are no longer mainly children [9, 10], and the largest market is the home one.",
  `a drag over the white of a page stays by the pointer (${white})`
)
await drag(await at("Rule", 0.05), await at("None", 0.99))
const table = await copy()
check(
  table?.startsWith(
    "Rule\tWhat it requires\tRelief for a small seller\nProduct safety"
  ) && table.endsWith("\nGuarantee\tAt least two years\tNone"),
  `a table is copied in its rows and columns (${JSON.stringify(table?.slice(-60))})`
)
await shot("copy-table")

// Reader, pressed with Command or Control, opens the library in a tab, and
// what is open here stays.
const here = page.url()
const opened = context.waitForEvent("page")
await page
  .getByRole("link", { name: "Reader" })
  .click({ modifiers: ["ControlOrMeta"], noWaitAfter: true })
const tab = await opened
await tab.getByRole("heading", { name: "Library" }).waitFor()
check(page.url() === here, "Reader opens in a tab with Command or Control")

for (const error of errors.filter((e) => !/\[W:onnxruntime/.test(e))) {
  fail(`error: ${error.slice(0, 300)}`)
}
await context.close()
own?.close()
