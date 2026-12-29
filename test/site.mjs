// What runs in a website open in the iOS app (`extension/src/in-app.tsx`), in
// WebKit, on a page made here: what it tells the app and what it does when
// told. Run `node ios/tools/export.mjs` first.

import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"

import { devices, webkit } from "playwright"

const SCRIPT = await readFile("./ios/App/Resources/site.js", "utf8")

const paragraphs = Array.from(
  { length: 60 },
  (_, at) =>
    `<p id="p${at}">Paragraph ${at} says something of its own. It has a second sentence, which is a little longer than the first.</p>`
).join("")
// A notice whose hidden styles outweigh the article, and a body that names
// the window's own scrolling, as Wikipedia has them.
const PAGE = `<!doctype html><html lang="en"><head><title>A page</title>
<meta name="viewport" content="width=device-width">
<style>body { overflow: auto scroll; margin: 0; font: 18px/1.5 sans-serif }
#foot { position: fixed; inset: auto 0 0; background: #ddd; height: 80px }</style></head>
<body><main><div id="siteNotice"><style>${".a { color: red } ".repeat(2000)}</style>
<p>Please give to this site today, before the year ends.</p></div>
<h1>The title</h1>${paragraphs}</main>
<div id="foot" hidden><button>Accept</button></div></body></html>`

const browser = await webkit.launch()
try {
  const context = await browser.newContext(devices["iPhone 15"])
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.route("https://site.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: PAGE })
  )
  await page.goto("https://site.test/")
  await page.evaluate(() => {
    globalThis.told = []
    const reader = {
      postMessage: (message) => globalThis.told.push(structuredClone(message)),
    }
    globalThis.webkit = { messageHandlers: { reader } }
  })
  await page.evaluate(SCRIPT)

  const last = (type) =>
    page.evaluate(
      (of) => globalThis.told.findLast((message) => message.type === of),
      type
    )
  const soon = async (what, check) => {
    for (let tries = 0; tries < 30; tries++) {
      if (await check()) {
        console.log("ok", what)
        return
      }
      await page.waitForTimeout(100)
    }
    assert.fail(what)
  }
  const tell = (reading) =>
    page.evaluate(
      (now) =>
        globalThis.readerTell({
          reading: now,
          following: true,
          word: true,
          sentence: true,
          reads: {},
        }),
      reading
    )
  const topOf = (id) =>
    page.evaluate(
      (of) => document.getElementById(of).getBoundingClientRect().top,
      id
    )

  const { spoken } = await last("page")
  assert.ok(spoken.startsWith("The title"), spoken.slice(0, 80))
  assert.ok(!spoken.includes("Please give"))
  console.log("ok the text, without the notice")

  // The word heard is lit, and its line held a third of the way down.
  const { height } = page.viewportSize()
  await tell(true)
  const start = spoken.indexOf("Paragraph 30")
  await page.evaluate((at) => globalThis.readerHears(at, at + 40, 0, 9), start)
  await soon(
    "the page follows",
    async () => Math.abs((await topOf("p30")) - height / 3) < 40
  )
  const lit = await page.evaluate(() =>
    [...CSS.highlights.get("reader-word")].map(String)
  )
  assert.deepEqual(lit, ["Paragraph"])
  await tell(false)
  assert.ok(await page.evaluate(() => !CSS.highlights.has("reader-word")))
  console.log("ok lit, and no longer")

  await page.evaluate(
    (at) => globalThis.readerGo(at),
    spoken.indexOf("Paragraph 45")
  )
  await soon(
    "a place is shown",
    async () => Math.abs((await topOf("p45")) - height / 3) < 40
  )

  await page.evaluate(() => {
    const range = document.createRange()
    range.selectNodeContents(document.getElementById("p45"))
    getSelection().addRange(range)
  })
  const span = await page.evaluate(() => globalThis.readerSelection())
  assert.equal(
    spoken.slice(span.start, span.end).slice(0, 28),
    "Paragraph 45 says something "
  )
  console.log("ok the selection")

  await page.tap("#p46", { position: { x: 60, y: 12 } })
  await soon("a tap reads from its sentence", async () =>
    spoken
      .slice((await last("read"))?.start ?? 0)
      .startsWith("Paragraph 46 says")
  )

  await page.evaluate(() => (document.getElementById("foot").hidden = false))
  await soon("a bar at the foot", async () => (await last("foot"))?.held)
  await page.evaluate(() => (document.getElementById("foot").hidden = true))
  await soon("no bar any more", async () => !(await last("foot")).held)

  // The page changes, and then changes its address alone.
  await page.evaluate(
    () => (document.getElementById("p0").textContent = "New.")
  )
  await soon("a changed text", async () =>
    (await last("page")).spoken.includes("New.")
  )
  const known = await page.evaluate(() => globalThis.told.length)
  await page.evaluate(() => globalThis.readerAnew())
  assert.equal(await page.evaluate(() => globalThis.told.length), known + 1)
  console.log("ok told anew")

  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
