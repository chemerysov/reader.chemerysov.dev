// Nothing is heard away from the text, from the build (pnpm build first): a
// reading is paused by going to the library or the settings, by their buttons,
// keys or the browser's own, and goes on from the same word on the way back;
// one still waiting for its voice is dropped; and no key starts one there.
// Nothing it plays is heard.
//   node test/leave.mjs          ENGINE=webkit or firefox for those
import { serve } from "../tools/serve.mjs"
import { open } from "./voices.mjs"

const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const { context, page, errors } = await open()

function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}
const check = (ok, message) =>
  ok ? console.log(`ok  ${message}`) : fail(message)
const button = (name) => page.getByRole("button", { name })
const view = page.getByLabel("Text", { exact: true })

await page.goto(`${base}/app/new`, { waitUntil: "load" })
await page
  .locator('button[data-status]:not([data-status="starting"])')
  .waitFor()
const text = Array.from(
  { length: 60 },
  (_, i) =>
    `Sentence number ${i + 1} is here to be read, slowly and to its end.`
).join("\n")
await page.getByLabel("Text to read aloud").fill(text)

// The clock of the audio, which stands still while nothing can be heard.
const clock = () =>
  page.evaluate(() => [window.audio.state, window.audio.currentTime])
async function silent() {
  await page
    .waitForFunction(() => window.audio.state === "suspended", null, {
      timeout: 2000,
    })
    .catch(() => undefined)
  const [state, before] = await clock()
  await page.waitForTimeout(400)
  const [, after] = await clock()
  return state === "suspended" && before === after
}
const lit = () =>
  page.evaluate(
    () =>
      CSS.highlights?.get("reader-word")?.values().next().value?.cloneContents()
        .textContent ?? "none"
  )
const seen = () =>
  page.evaluate(() => {
    const range = CSS.highlights?.get("reader-word")?.values().next().value
    const rect = range?.getBoundingClientRect()
    return rect === undefined || (rect.top > 48 && rect.bottom < innerHeight)
  })

// Asked for and left before the voice is ready.
await button("Read aloud").click()
await page.keyboard.press("l")
await page.getByRole("heading", { name: "Library" }).waitFor()
await page.locator('[data-status="ready"]').waitFor({ timeout: 600_000 })
await page.waitForTimeout(1500)
check(
  await page.evaluate(() => window.pieces.length === 0),
  "a reading left while its voice loads is not heard"
)
await page.keyboard.press("l")
await view.waitFor()

// Under way, far enough down that the text has scrolled.
await view.getByText("Sentence number 1 is").waitFor()
await view.evaluate((element) => (element.scrollTop = 900))
const line = await page.evaluate(() => {
  const node = document.querySelector("[data-at]").firstChild
  const range = new Range()
  const at = node.data.indexOf("Sentence number 34")
  range.setStart(node, at)
  range.setEnd(node, at + 8)
  const rect = range.getBoundingClientRect()
  return { x: rect.left + rect.width / 3, y: rect.top + rect.height / 2 }
})
await page.mouse.click(line.x, line.y)
await page.waitForFunction(
  () => window.pieces.length > 0 && window.audio.state === "running",
  null,
  { timeout: 120_000 }
)
await page.waitForTimeout(600)

const WAYS = {
  "the logo": () => page.getByRole("link", { name: "Reader" }).click(),
  "the settings button": () => button("Settings").click(),
  L: () => page.keyboard.press("l"),
  S: () => page.keyboard.press("s"),
}
for (const [name, go] of Object.entries(WAYS)) {
  await go()
  await page.getByRole("heading", { name: /^(Library|Settings)$/ }).waitFor()
  const quiet = await silent()
  const word = String(await lit())
  // Neither the keys of a reading nor a selection start one here.
  await page.evaluate(() => document.activeElement?.blur())
  for (const key of ["Space", "ArrowRight", "f", "ControlOrMeta+Enter"]) {
    await page.keyboard.press(key)
  }
  const still = await silent()
  await page.goBack()
  await view.waitFor()
  await button("Resume").waitFor()
  check(
    quiet && still && word === String(await lit()) && (await seen()),
    `${name} silences the reading, which waits at its word (${word})`
  )
  await button("Resume").click()
  await page.waitForFunction(() => window.audio.state === "running")
  await page.waitForTimeout(300)
}
await page.goForward()
check(await silent(), "going forward to the settings silences it too")
await page.keyboard.press("Escape")
await button("Resume").waitFor()
await button("Resume").click()
// The arrows step with the focus on the button just pressed.
const count = async () =>
  Number(
    /Sentence (\d+) of/.exec(await page.locator("main output").innerText())?.[1]
  )
const at = await count()
await page.keyboard.press("ArrowRight")
// The bar counts again once the sentence stepped to is ready to be heard.
await page.waitForFunction(
  () =>
    /Sentence \d+ of/.test(document.querySelector("main output")?.textContent),
  null,
  { timeout: 60_000 }
)
check(
  (await count()) === at + 1,
  "the arrows step right after a button is pressed"
)

for (const error of errors.filter((e) => !/\[W:onnxruntime/.test(e))) {
  fail(`error: ${error.slice(0, 300)}`)
}
await context.close()
own?.close()
