// A table longer than the window read fast, from the build (pnpm build
// first): every cell is read after the name of its column, and neither the
// page nor what is lit up goes to that name and back. Nothing it plays is
// heard.
//   node test/tables.mjs        ENGINE=webkit or firefox for those
//   BASE=<address> tries a site that is up already.
import { join } from "node:path"

import { serve } from "../tools/serve.mjs"
import { fixtures, TOWNS } from "./fixtures.mjs"
import { open } from "./voices.mjs"

const files = await fixtures()
const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const { context, page, errors } = await open({
  settings: {
    pageLayout: "geometry",
    voice: { model: "kitten-nano", voice: "eleanor" },
  },
})
await context.addInitScript(() => localStorage.setItem("reader-speed", "4"))
await page.setViewportSize({ width: 1100, height: 560 })
// What is lit up as the word being heard, and what scrolls.
await context.addInitScript(() => {
  window.heard = () =>
    CSS.highlights.get("reader-word")?.values().next().value?.cloneContents()
      .textContent ?? ""
  window.view = () => {
    let view = document.querySelector("[data-at]")
    while (
      view !== null &&
      !/auto|scroll/.test(getComputedStyle(view).overflowY)
    ) {
      view = view.parentElement
    }
    return view
  }
})
const check = (ok, message) => {
  console.log(`${ok ? "ok " : "FAIL"} ${message}`)
  if (!ok) {
    process.exitCode = 1
  }
}

for (const name of ["towns.pdf", "towns.md"]) {
  await page.goto(`${base}/app/`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "Library" }).waitFor()
  await page.locator('input[type="file"]').setInputFiles(join(files, name))
  const first = page.locator("[data-at]", { hasText: TOWNS.rows[0][0] })
  await first.waitFor()
  await first.click()
  await page.waitForFunction(() => CSS.highlights?.get("reader-word")?.size > 0)
  const seen = await page.evaluate(async (last) => {
    const view = window.view()
    const words = []
    const ends = performance.now() + 60_000
    let top = view.scrollTop
    let back = 0
    while (performance.now() < ends && window.heard() !== last) {
      await new Promise(requestAnimationFrame)
      back = Math.max(back, top - view.scrollTop)
      top = view.scrollTop
      const word = window.heard()
      if (word !== "" && word !== words.at(-1)) {
        words.push(word)
      }
    }
    return { words, back, top }
  }, TOWNS.rows[24][0])
  await page.keyboard.press("Escape")
  // Firefox reports what a page still loads as it is left as an error.
  await page.waitForLoadState("networkidle")
  const towns = TOWNS.rows.slice(0, 24).map(([town]) => town)
  const read = towns.filter((town) => seen.words.includes(town))
  check(read.length >= 22, `${name}: its rows are read (${read.length} of 24)`)
  check(
    seen.top > 200 && seen.back < 1,
    `${name}: the page only moves down (${Math.round(seen.top)} px, back ${Math.round(seen.back)} px)`
  )
  const named = seen.words.filter((word) =>
    TOWNS.names.join(" ").split(" ").includes(word)
  )
  check(
    named.length === 0,
    `${name}: no column's name is gone to (${named.join(" ")})`
  )
}

check(errors.length === 0, "no errors")
for (const error of errors) {
  console.log(`     ${error}`)
}
await context.close()
own?.close()
