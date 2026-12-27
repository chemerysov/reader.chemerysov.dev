// A CV, from the build (pnpm build first): the date and the place at the right
// of each entry are read with their own lines, down the page, with the layout
// model and without it, and a click on a date reads on from there. Nothing it
// plays is heard.
//   node test/entries.mjs        ENGINE=webkit or firefox for those
import { join } from "node:path"

import { serve } from "../tools/serve.mjs"
import { CV, fixtures } from "./fixtures.mjs"
import { open } from "./voices.mjs"

const files = await fixtures()
const own = await serve()
const check = (ok, message) => {
  console.log(`${ok ? "ok " : "FAIL"} ${message}`)
  if (!ok) {
    process.exitCode = 1
  }
}

for (const pageLayout of ["geometry", "model"]) {
  // oxlint-disable no-await-in-loop -- One browser after another.
  const { context, page, errors } = await open({
    settings: {
      pageLayout,
      voice: { model: "kitten-nano", voice: "eleanor" },
    },
  })
  await page.goto(`${own.url}/app/`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "Library" }).waitFor()
  await page.locator('input[type="file"]').setInputFiles(join(files, "cv.pdf"))
  const words = page.locator('[data-page="0"] .pdf-words [data-at]')
  await words.first().waitFor({ timeout: 120_000 })
  const read = (await words.allTextContents()).join(" ")
  check(
    read === CV,
    `${pageLayout}: every line is read with its date or its place`
  )
  if (read !== CV) {
    console.log(`     ${read}`)
  }
  await words.getByText("2018", { exact: true }).first().click()
  await page.waitForFunction(
    () =>
      CSS.highlights === undefined ||
      [...(CSS.highlights.get("reader-sentence") ?? [])]
        .map(String)
        .join(" ")
        .startsWith("2018"),
    null,
    { timeout: 120_000 }
  )
  check(true, `${pageLayout}: a click on a date reads from it`)
  await page.keyboard.press("ArrowRight")
  await page.waitForFunction(
    () =>
      CSS.highlights === undefined ||
      [...(CSS.highlights.get("reader-sentence") ?? [])]
        .map(String)
        .join(" ")
        .includes("Checked"),
    null,
    { timeout: 120_000 }
  )
  check(true, `${pageLayout}: and goes on to the line below`)
  check(errors.length === 0, `no errors (${errors.join(" | ").slice(0, 300)})`)
  await context.close()
}
own.close()
