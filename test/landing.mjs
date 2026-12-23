// The landing page, from the build (pnpm build first): its header stays in
// sight as the page scrolls, and its recording plays from the button, with
// the sentence and the word being heard lit up in the page's order, through a
// pause, a change of speed and to the end. Nothing it plays is heard.
//   node test/landing.mjs          ENGINE=webkit or firefox for those
import { readFile } from "node:fs/promises"

import { serve } from "../tools/serve.mjs"
import { open } from "./voices.mjs"

const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const { context, page, errors } = await open()
const narration = JSON.parse(await readFile("src/site/narration.json", "utf8"))

function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}
const check = (ok, message) =>
  ok ? console.log(`ok  ${message}`) : fail(message)
const button = (name) => page.getByRole("button", { name })

const asked = []
page.on("request", (request) => asked.push(new URL(request.url()).pathname))
await page.goto(`${base}/`, { waitUntil: "load" })
const listen = button("Listen to this page")
await listen.waitFor()
check(
  (await page.evaluate(() => document.documentElement.dataset.narration)) ===
    "current",
  "the recording reads the page as it stands"
)
check(
  !asked.some((path) => path.endsWith(".mp3")),
  "the recording is not fetched until it is asked for"
)

// The header stays at the top of the window.
await page.mouse.wheel(0, 1600)
await page.waitForTimeout(400)
const header = await page.locator("header").boundingBox()
check(
  header.y === 0 && (await page.evaluate(() => scrollY)) > 1000,
  `the header follows the scroll (at ${header.y})`
)
await page.evaluate(() => scrollTo(0, 0))

// Notes each word and sentence as it is lit up.
await page.evaluate(() => {
  window.lit = { words: [], sentences: [] }
  // Runs in the page, so it cannot move out of this function.
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const note = (list, name) => {
    const range = [...(CSS.highlights?.get(name) ?? [])][0]
    // oxlint-disable-next-line typescript/no-base-to-string -- A Range gives its text.
    const text = range?.toString() ?? ""
    if (text !== "" && list.at(-1) !== text) {
      list.push(text)
    }
  }
  const look = () => {
    note(window.lit.words, "reader-word")
    note(window.lit.sentences, "reader-sentence")
    requestAnimationFrame(look)
  }
  look()
})
const highlights = await page.evaluate(() => typeof Highlight !== "undefined")
const lit = () => page.evaluate(() => window.lit)
// Every word of the recording in its order, as the page shows it.
const words = narration.sentences.flatMap((sentence) =>
  sentence.words.map(([from, to]) =>
    narration.pieces[sentence.piece].slice(from, to)
  )
)

await listen.click()
await button("Pause").waitFor({ timeout: 30_000 })
check(
  asked.filter((path) => path.endsWith(".mp3")).length === 1,
  "the button fetches the recording"
)
await page.waitForFunction(() => window.pieces.length > 0)
const whole = await page.evaluate(() => window.pieces[0].seconds)
check(
  Math.abs(whole - narration.seconds) < 0.2,
  `the whole recording plays (${whole.toFixed(1)} s of ${narration.seconds})`
)
if (highlights) {
  await page.waitForFunction(() => window.lit.words.length >= 6, null, {
    timeout: 30_000,
  })
  const first = await lit()
  check(
    first.words.join(" ") === words.slice(0, first.words.length).join(" ") &&
      first.sentences[0] === narration.pieces[0],
    `the words are lit up as they are read (${first.words.join(" ")})`
  )
}

// A pause holds the word; the speed changes where the reading is.
await button("Pause").click()
await button("Resume").waitFor()
const held = (await lit()).words.length
await page.waitForTimeout(700)
check((await lit()).words.length === held, "a pause holds the reading")
await button("Resume").click()
await button("Pause").waitFor()
const speed = button("Speed")
await speed.click()
await speed.click()
await speed.click()
check((await speed.innerText()) === "2×", "the speed steps up to 2×")
const pieces = await page.evaluate(() =>
  window.pieces.map((piece) => piece.seconds)
)
check(
  pieces.length === 4 && pieces[3] < whole / 2 && pieces[3] > whole / 2 - 12,
  `a change of speed goes on from where the reading was (${pieces.map((s) => s.toFixed(1)).join(", ")} s)`
)

// The page follows the reading down, until it is scrolled by hand.
if (highlights) {
  await page.waitForFunction(() => scrollY > 300, null, { timeout: 60_000 })
  check(true, "the page follows the reading")
}

// To the end at 2×, where the bar goes and nothing stays lit.
await page.locator("[data-listening]").waitFor({
  state: "hidden",
  timeout: 120_000,
})
if (highlights) {
  const all = await lit()
  // At twice the speed a word of one sound can pass between two looks.
  let at = 0
  const inOrder = all.words.every((word) => {
    at = words.indexOf(word, at) + 1
    return at > 0
  })
  check(
    inOrder && all.words.length >= words.length * 0.97,
    `the words were lit up in their order to the end (${all.words.length} of ${words.length})`
  )
  check(
    all.sentences.length === narration.sentences.length,
    `and every sentence (${all.sentences.length} of ${narration.sentences.length})`
  )
  check(
    await page.evaluate(
      () =>
        CSS.highlights.get("reader-word").size === 0 &&
        CSS.highlights.get("reader-sentence").size === 0
    ),
    "nothing stays lit after the end"
  )
} else {
  console.log("    this browser has no highlights; the recording still plays")
}

// Stop ends it, and Escape does.
await listen.click()
await button("Pause").waitFor()
await button("Stop").click()
await page.locator("[data-listening]").waitFor({ state: "hidden" })
await listen.click()
await button("Pause").waitFor()
await page.keyboard.press("Escape")
await page.locator("[data-listening]").waitFor({ state: "hidden" })
check(true, "Stop and Escape end the reading")

// On a phone the bar fits.
await page.setViewportSize({ width: 390, height: 844 })
await page.evaluate(() => scrollTo(0, 0))
await listen.click()
await button("Pause").waitFor()
const bar = await page.locator("[data-listening] > div").boundingBox()
check(
  bar.x >= 0 &&
    bar.x + bar.width <= 390 &&
    (await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth
    )),
  "the bar fits a phone"
)
await button("Stop").click()

for (const error of errors) {
  fail(`error: ${error.slice(0, 300)}`)
}
await context.close()

// Without scripts the page offers no recording, and is whole without it.
{
  const { context: plain, page: still } = await open()
  await plain.route(/\.js(\?|$)/, (route) => route.abort())
  await still.goto(`${base}/`, { waitUntil: "load" })
  check(
    (await still.getByRole("heading", { level: 1 }).isVisible()) &&
      (await still.locator("[data-listen]").isHidden()),
    "without its script the page offers no recording"
  )
  await plain.close()
}
own?.close()
