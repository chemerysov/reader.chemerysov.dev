// The right arrow pressed fast, from the build (pnpm build first): the
// reading of a document goes on over the ends of its pages, however far ahead
// of the voice it is, waits where its pages are not ready, and ends only with
// the document. Nothing it plays is heard.
//   node test/steps.mjs        ENGINE=webkit or firefox for those
import { join } from "node:path"

import { serve } from "../tools/serve.mjs"
import { fixtures } from "./fixtures.mjs"
import { open } from "./voices.mjs"

const files = await fixtures()
const own = await serve()
const { context, page, errors } = await open({
  settings: {
    pageLayout: "geometry",
    voice: { model: "kitten-nano", voice: "eleanor" },
  },
})
const check = (ok, message) => {
  console.log(`${ok ? "ok " : "FAIL"} ${message}`)
  if (!ok) {
    process.exitCode = 1
  }
}
const button = (name) => page.getByRole("button", { name })
const pageRead = () =>
  page.evaluate(() => {
    const range = CSS.highlights?.get("reader-sentence")?.values().next().value
    return Number(
      range?.startContainer.parentElement?.closest("[data-page]")?.dataset
        .page ?? -1
    )
  })

await page.goto(`${own.url}/app/`, { waitUntil: "load" })
await page.getByRole("heading", { name: "Library" }).waitFor()
await page.locator('input[type="file"]').setInputFiles(join(files, "links.pdf"))
await page.locator('[data-page="0"] .pdf-words [data-at]').first().waitFor()
await button("Read aloud").click()
await page.waitForFunction(() => CSS.highlights?.get("reader-word")?.size > 0)

let stopped = 0
for (let i = 0; i < 45; i++) {
  await page.keyboard.press("ArrowRight")
  await page.waitForTimeout(25)
  if ((await button("Pause").count()) === 0) {
    stopped = i + 1
    break
  }
}
check(stopped === 0, `forty-five fast steps do not stop it (${stopped})`)
await page.waitForFunction(() => CSS.highlights?.get("reader-word")?.size > 0)
const at = await pageRead()
check(at >= 2, `the reading is pages further on (${at + 1})`)

// Paused, it steps as far and stays paused.
await page.keyboard.press("Space")
await button("Resume").waitFor()
for (let i = 0; i < 30; i++) {
  await page.keyboard.press("ArrowRight")
}
await page.waitForTimeout(500)
check(
  (await button("Resume").count()) === 1,
  "a paused reading steps on and stays paused"
)
await page.keyboard.press("Space")
await page.waitForFunction(() => CSS.highlights?.get("reader-word")?.size > 0)
const later = await pageRead()
check(later > at, `and goes on from there (${later + 1})`)

// Past the last sentence there is nothing to go on to.
for (let i = 0; i < 200 && (await button("Pause").count()) === 1; i++) {
  await page.keyboard.press("ArrowRight")
  await page.waitForTimeout(25)
}
await button(/^(?:Read aloud|Continue)/).waitFor()
check(true, "it ends with the document")

// Back, from a sentence that is read from its middle on, over the pages.
const sentence = () =>
  page.evaluate(() =>
    CSS.highlights
      ?.get("reader-sentence")
      ?.values()
      .next()
      .value?.cloneContents()
      .textContent.replace(/\s+/g, " ")
      .trim()
  )
const reads = (wanted) =>
  page.waitForFunction(
    (words) =>
      CSS.highlights
        ?.get("reader-sentence")
        ?.values()
        .next()
        .value?.cloneContents()
        .textContent.replace(/\s+/g, " ")
        .trim()
        .startsWith(words) === true,
    wanted
  )
await button(/^Page \d+ of/).click()
await page.getByLabel("Page", { exact: true }).fill("2")
await page.keyboard.press("Enter")
await page
  .locator('[data-page="1"] .pdf-words > span', { hasText: /^Their$/ })
  .first()
  .click()
await reads("Their only work")
await page.waitForTimeout(2600)
await page.keyboard.press("ArrowLeft")
await reads("Part 2")
check(true, "a step back goes to the sentence before, well into a sentence")
// Paused, so that the short heading does not run out.
await page.keyboard.press("Space")
await button("Resume").waitFor()
await page.keyboard.press("ArrowLeft")
await page.waitForFunction(
  () =>
    CSS.highlights
      ?.get("reader-sentence")
      ?.values()
      .next()
      .value?.startContainer.parentElement?.closest('[data-page="0"]') != null
)
check(
  (await sentence()).startsWith("Their only work"),
  "and over the start of a page to the one before"
)
const last = await sentence()
await page.keyboard.press("ArrowLeft")
await page.waitForTimeout(500)
check(
  (await button("Resume").count()) === 1 && (await sentence()) !== last,
  "a paused reading steps back and stays paused"
)
for (let i = 0; i < 40; i++) {
  await page.keyboard.press("ArrowLeft")
}
await reads("Part 1")
check(true, "as far as the first sentence of the document")

check(errors.length === 0, "no errors")
for (const error of errors) {
  console.log(`     ${error}`)
}
await context.close()
own.close()
