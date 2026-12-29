// A finger that misses a button of the bar reads nothing, from the build (pnpm
// build first): beside the bar and below it on a phone the text is left alone,
// and everywhere else a tap still reads from its sentence. Nothing it plays is
// heard.
//   node test/beside.mjs         ENGINE=webkit for that
import { serve } from "../tools/serve.mjs"
import { open } from "./voices.mjs"

const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const { context, page, errors } = await open({
  settings: { voice: { model: "kitten-nano", voice: "eleanor" } },
  options: { viewport: { width: 390, height: 844 }, hasTouch: true },
})
const check = (ok, message) => {
  console.log(`${ok ? "ok " : "FAIL"} ${message}`)
  if (!ok) {
    process.exitCode = 1
  }
}
const button = (name) => page.getByRole("button", { name, exact: true })
const lit = () =>
  page.evaluate(
    () =>
      CSS.highlights
        ?.get("reader-sentence")
        ?.values()
        .next()
        .value?.cloneContents().textContent ?? ""
  )

await page.goto(`${base}/app/new`, { waitUntil: "load" })
await page
  .locator('button[data-status]:not([data-status="starting"])')
  .waitFor()
const text = Array.from(
  { length: 60 },
  (_, i) => `Sentence number ${i + 1} is here to be read to its end.`
).join(" ")
await page.getByLabel("Text to read aloud").fill(text)
await button("Read aloud").tap()
await page.waitForFunction(() => CSS.highlights?.get("reader-word")?.size > 0)
await button("Pause").tap()
await button("Resume").waitFor()
// The bar comes back to the foot, and takes presses a moment later.
await page.waitForTimeout(800)
const before = await lit()
check(before.includes("number 1 "), "the first sentence is being read")

const back = await button("Previous sentence").boundingBox()
const bar = await button("Previous sentence").evaluate((element) => {
  const box = element.closest("[data-bar]").getBoundingClientRect()
  return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }
})
const middle = back.y + back.height / 2
// Only where the text is, and not the bar, is anything to be missed.
for (const [name, x, y] of [
  ["left of the bar", bar.left / 2 + 8, middle],
  ["right of the bar", (bar.right + 390) / 2 - 8, middle],
  ["below the bar", 60, bar.bottom + 8],
  ["just above the bar", 60, bar.top - 6],
]) {
  await page.touchscreen.tap(x, y)
  await page.waitForTimeout(300)
  check(
    (await button("Resume").count()) === 1 && (await lit()) === before,
    `a tap ${name} reads nothing`
  )
}

await page.touchscreen.tap(120, bar.top - 120)
await page.waitForFunction(
  (was) => {
    const now = CSS.highlights?.get("reader-sentence")?.values().next().value
    return now !== undefined && now.cloneContents().textContent !== was
  },
  before,
  { timeout: 20_000 }
)
check(true, `a tap on the text reads from it (${await lit()})`)

for (const error of errors.filter((e) => !/\[W:onnxruntime/.test(e))) {
  check(false, `error: ${error.slice(0, 300)}`)
}
await context.close()
own?.close()
