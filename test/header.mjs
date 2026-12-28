// The app's header at the widths of phones and tablets, from the build (pnpm
// build first): nothing in it lies over anything else or leaves the page, with
// a text and with a PDF open, while the voice is not there yet, downloads, and
// could not be downloaded.
//   node test/header.mjs          ENGINE=webkit or firefox for those,
//                               SHOTS=<folder> for pictures
import { chromium, firefox, webkit } from "playwright"

import { MODELS, serve } from "../tools/serve.mjs"
import { muted, muteWebAudio } from "./silence.mjs"

const WIDTHS = [320, 344, 360, 375, 393, 412, 480, 600, 639, 640, 700, 768, 900]

const engine = process.env.ENGINE ?? "chromium"
const own = await serve()
const browser = await { chromium, firefox, webkit }[engine].launch(
  muted[engine]
)

let failed = false
function check(holds, what) {
  console.log(`${holds ? "ok " : "FAIL"} ${what}`)
  failed ||= !holds
}

// The pairs that overlap, and what leaves the page, by their names.
const crossed = () => {
  const parts = [...document.querySelectorAll("header a, header button")]
    .map((each) => ({
      name: each.getAttribute("aria-label") ?? each.textContent,
      box: each.getBoundingClientRect(),
    }))
    .filter(({ box }) => box.width > 0)
  // The logo keeps its size.
  const logo = document.querySelector("header a svg").getBoundingClientRect()
  const link = document.querySelector("header a").getBoundingClientRect()
  const wrong = parts
    .filter(({ box }) => box.left < 0 || box.right > innerWidth)
    .map(({ name }) => `${name} leaves the page`)
  for (const [i, a] of parts.entries()) {
    for (const b of parts.slice(i + 1)) {
      if (a.box.left < b.box.right - 0.5 && b.box.left < a.box.right - 0.5) {
        wrong.push(
          `${a.name} and ${b.name}, ${Math.round(a.box.right - b.box.left)} px`
        )
      }
    }
  }
  if (logo.width < 22 || logo.right > link.right) {
    wrong.push("the logo is squeezed")
  }
  return wrong
}

async function measured(page, what) {
  const wrong = []
  for (const width of WIDTHS) {
    // oxlint-disable-next-line no-await-in-loop -- One page has one width at a time.
    await page.setViewportSize({ width, height: 800 })
    // oxlint-disable-next-line no-await-in-loop -- As above.
    const pairs = await page.evaluate(crossed)
    if (process.env.SHOTS) {
      // oxlint-disable-next-line no-await-in-loop -- As above.
      await page.screenshot({
        path: `${process.env.SHOTS}/${what.replaceAll(/[ ,]+/g, "-")}-${width}.png`,
        clip: { x: 0, y: 0, width, height: 56 },
      })
    }
    wrong.push(...pairs.map((pair) => `${width}: ${pair}`))
  }
  check(wrong.length === 0, `${what} ${wrong.join("; ")}`)
}

async function tried(kind, voice, open) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  })
  await context.addInitScript(muteWebAudio)
  await context.addInitScript(
    (chosen) =>
      localStorage.setItem(
        "reader-settings",
        JSON.stringify({ voice: chosen })
      ),
    voice
  )
  const what = `${kind} read by ${voice.voice}`
  // The model's files are held back, and then refused.
  const { promise: refused, resolve: refuse } = Promise.withResolvers()
  await context.route(
    (url) => url.pathname.startsWith(MODELS) && /onnx/.test(url.pathname),
    async (route) => {
      await refused
      await route.abort()
    }
  )
  const page = await context.newPage()
  await page.goto(`${own.url}/app/new`)
  await open(page)
  const status = (is) => page.locator(`header [data-status=${is}]`).waitFor()
  await status("idle")
  await measured(page, `${what}, no voice yet`)
  await page.getByRole("button", { name: "Read aloud" }).first().click()
  await status("loading")
  await measured(page, `${what}, the voice downloading`)
  refuse()
  await status("error")
  await measured(page, `${what}, the voice not to be had`)
  await context.close()
}

// The voices with a short name and a long one.
const HEART = { model: "kokoro", voice: "af_heart" }
const ISABELLA = { model: "kokoro", voice: "bf_isabella" }

await tried("a text", ISABELLA, async (page) => {
  await page.locator("textarea").fill("The man they asked was Crito.")
  await page.getByRole("button", { name: "Read aloud" }).first().waitFor()
})
const pdf = async (page) => {
  await page
    .locator('input[type="file"]')
    .setInputFiles("node_modules/.cache/reader-fixtures/book.pdf")
  await page.getByRole("button", { name: "Read aloud" }).first().waitFor()
  await page.getByRole("button", { name: /^Page/ }).waitFor()
}

await tried("a PDF", HEART, pdf)
await tried("a PDF", ISABELLA, pdf)

await browser.close()
await own.close()
process.exitCode = failed ? 1 : 0
