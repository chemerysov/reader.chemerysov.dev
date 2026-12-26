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
check(at >= 3, `the reading is pages further on (${at + 1})`)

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

check(errors.length === 0, "no errors")
for (const error of errors) {
  console.log(`     ${error}`)
}
await context.close()
own.close()
