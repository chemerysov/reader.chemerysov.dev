// Reads text aloud in Chromium from the build (pnpm build first): a download
// that fails and is tried again, a reading paused, resumed and finished, one
// started and stopped from the keyboard. Checks what the legal page says
// about privacy too: nothing goes to another server before the first reading,
// and once the model is in the browser nothing does at all. Every run starts
// with an empty browser, and the models come from the build's server, which
// keeps them on disk.
//   node test/speak.mjs
import { mkdir } from "node:fs/promises"

import { chromium, firefox, webkit } from "playwright"

import { serve } from "../tools/serve.mjs"
import { muted, muteWebAudio } from "./silence.mjs"

const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
// ENGINE=webkit or firefox runs it in those instead.
const engine = process.env.ENGINE ?? "chromium"
const context = await { chromium, firefox, webkit }[
  engine
].launchPersistentContext("", {
  ...muted[engine],
  viewport: { width: 1280, height: 800 },
})
await context.addInitScript(muteWebAudio)
// The library has a check of its own (`test/library.mjs`); here every visit
// starts with an empty field.
await context.addInitScript(() => {
  if (localStorage.getItem("reader-settings") === null) {
    localStorage.setItem(
      "reader-settings",
      JSON.stringify({ keepTexts: false })
    )
  }
})
const page = context.pages()[0] ?? (await context.newPage())
const origins = new Set()
// The build's own server hands out the models in place of Hugging Face, at
// addresses that hold theirs.
context.on("request", (request) =>
  origins.add(
    request.url().includes("/https://huggingface.co/")
      ? "https://huggingface.co"
      : new URL(request.url()).origin
  )
)
const errors = []
page.on("pageerror", (error) => errors.push(String(error)))
// ONNX Runtime logs its warnings, such as where it runs each operation, as
// errors.
page.on(
  "console",
  (m) =>
    m.type() === "error" &&
    !m.text().includes("[W:onnxruntime") &&
    errors.push(m.text())
)

function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}

// Counts the audio the page plays, by wrapping the call that starts it, and
// keeps its audio context.
await page.addInitScript(() => {
  // oxlint-disable-next-line typescript/unbound-method -- Called below with the node as this.
  const start = AudioBufferSourceNode.prototype.start
  window.played = 0
  AudioBufferSourceNode.prototype.start = function (...args) {
    window.played += this.buffer?.duration ?? 0
    window.audio = this.context
    return start.apply(this, args)
  }
})

// WebKit's screenshots add a style of their own, which the page's policy
// refuses, so what a screenshot causes is dropped.
async function snap(options) {
  const image = await page.screenshot(options)
  await page.waitForTimeout(100)
  errors.splice(
    0,
    errors.length,
    ...errors.filter((e) => !/Refused to apply a stylesheet/.test(e))
  )
  return image
}

// Runs `task` with the reading's highlights taken off the page.
async function withoutHighlights(task) {
  await page.evaluate(() => {
    window.highlights = [...CSS.highlights.entries()]
    CSS.highlights.clear()
  })
  try {
    return await task()
  } finally {
    await page.evaluate(() => {
      for (const [name, highlight] of window.highlights) {
        CSS.highlights.set(name, highlight)
      }
    })
  }
}

// How many pixels differ between two screenshots, counted in the page.
function differingPixels(a, b) {
  return page.evaluate(
    async ([first, second]) => {
      // Runs in the page, so it cannot move out of this function.
      // oxlint-disable-next-line unicorn/consistent-function-scoping
      const pixels = async (data) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        const image = await createImageBitmap(new Blob([bytes]))
        const canvas = new OffscreenCanvas(image.width, image.height)
        const drawing = canvas.getContext("2d")
        drawing.drawImage(image, 0, 0)
        return drawing.getImageData(0, 0, image.width, image.height).data
      }
      const [x, y] = await Promise.all([pixels(first), pixels(second)])
      let differing = 0
      for (let i = 0; i < x.length; i += 4) {
        if (
          Math.abs(x[i] - y[i]) +
            Math.abs(x[i + 1] - y[i + 1]) +
            Math.abs(x[i + 2] - y[i + 2]) >
          24
        ) {
          differing++
        }
      }
      return differing
    },
    [a.toString("base64"), b.toString("base64")]
  )
}

async function visit() {
  origins.clear()
  await page.goto(`${base}/app/new`, { waitUntil: "load" })
  // Once the worker has looked for the voice in this browser.
  const voice = page.locator(
    'button[data-status]:not([data-status="starting"])'
  )
  await voice.waitFor()
  return voice.getAttribute("aria-label")
}

const button = (name) => page.getByRole("button", { name })
const text =
  "This is a test of Reader. It reads three sentences aloud, one after the other. This one is the last."

const status = await visit()
const isolated = await page.evaluate(() => crossOriginIsolated)
console.log(`status on arrival: ${status.replaceAll("\n", " ")}`)
console.log(`cross-origin isolated: ${isolated}`)
if (!isolated) fail("the page is not cross-origin isolated")
const own_origin = new URL(base).origin
const before = [...origins].filter((origin) => origin !== own_origin)
if (status.includes("not downloaded") && before.length > 0) {
  fail(`other servers reached before any reading: ${before.join(", ")}`)
}
await page.getByLabel("Text to read aloud").fill(text)

// A download that fails drops the reading, and pressing again tries again.
if (status.includes("not downloaded")) {
  await context.route(/huggingface\.co|hf\.co/, (route) => route.abort())
  await button(/Read aloud/).click()
  await page.getByText("Could not load the voice").waitFor({ timeout: 60_000 })
  if (!(await button(/Read aloud/).isEnabled())) {
    fail("after a failed download, Read aloud stays disabled")
  } else if (await button("Stop").isEnabled()) {
    fail("after a failed download, Stop stays enabled")
  } else {
    console.log("a failed download is reported, and can be tried again")
  }
  await context.unrouteAll()
}

// The text field before a reading, to compare with the view that takes its
// place. Leaving the field would show the view, and screenshots leave out
// the caret anyway.
const main = page.locator("main")
const box = await main.boundingBox()
const textArea = {
  x: box.x,
  y: box.y,
  width: box.width,
  height: Math.min(200, box.height),
}
const field = await snap({ clip: textArea })

const started = Date.now()
await button(/Read aloud/).click()
await page.getByText("Sentence 1 of 3").waitFor({ timeout: 600_000 })
console.log(`speaking after ${((Date.now() - started) / 1000).toFixed(1)} s`)

// Paused, the audio clock stands still; resumed, the reading goes on.
await button("Pause").click()
await button("Resume").waitFor()
const clock = () => page.evaluate(() => window.audio.currentTime)
const paused = await clock()
await page.waitForTimeout(1500)
if ((await clock()) !== paused) fail("the audio clock moves while paused")

// The text stays where it was when the view of the reading takes the field's
// place, compared without the highlights.
const view = await withoutHighlights(() => snap({ clip: textArea }))
const moved = await differingPixels(field, view)
console.log(`pixels that differ between field and view: ${moved}`)
await mkdir("test/shots", { recursive: true })
await snap({ path: `test/shots/reading-${engine}.png` })
if (moved > 0) fail("the text moves when the reading starts")

// The word highlighted goes through the text in order, each a word of it.
const heard = []
const look = async () => {
  const word = await page
    .evaluate(() => {
      const range = CSS.highlights.get("reader-word")?.values().next().value
      return range === undefined
        ? null
        : [
            range.startOffset,
            range.startContainer.textContent.slice(
              range.startOffset,
              range.endOffset
            ),
          ]
    })
    .catch(() => null)
  if (word !== null && heard.at(-1)?.[0] !== word[0]) heard.push(word)
}
const watch = setInterval(() => void look(), 50)
await button("Resume").click()
await page.locator('[data-status="ready"]').waitFor({ timeout: 120_000 })
clearInterval(watch)
const played = await page.evaluate(() => window.played)
console.log(
  `paused and resumed, then played to the end: ${played.toFixed(1)} s`
)
if (played < 4) fail("too little audio was played")
console.log(`words highlighted: ${heard.map(([, word]) => word).join(" ")}`)
const inOrder = heard.every(
  ([offset, word], i) =>
    text.slice(offset, offset + word.length) === word &&
    /^[\w'’]+$/.test(word) &&
    (i === 0 || offset > heard[i - 1][0])
)
if (heard.length < 10 || !inOrder) {
  fail("the highlighted words do not follow the text")
}
console.log(
  `reached during the first visit: ${[...origins].toSorted((a, b) => a.localeCompare(b)).join(", ")}`
)

// At twice the speed, from the menu, the same text takes half as long.
await button(/^Speed/).click()
await page.getByRole("menuitemradio", { name: "2×" }).click()
await page.evaluate(() => (window.played = 0))
await button(/Read aloud/).click()
await page.locator('[data-status="ready"]').waitFor({ timeout: 120_000 })
const twice = await page.evaluate(() => window.played)
console.log(
  `at 2×: ${twice.toFixed(1)} s, ${(twice / played).toFixed(2)} of 1×`
)
if (Math.abs(twice / played - 0.5) > 0.03) fail("2× does not halve the audio")

// The speed changes at once in the middle of a sentence, from the keyboard.
await page.evaluate(() => (window.played = 0))
await button(/Read aloud/).click()
await page.getByText("Sentence 1 of 3").waitFor({ timeout: 120_000 })
await page.waitForTimeout(400)
for (let i = 0; i < 4; i++) {
  await page.keyboard.press(">")
}
await button("Speed, 3×").waitFor()
await page.locator('[data-status="ready"]').waitFor({ timeout: 120_000 })
console.log("sped up from 2× to 3× mid-sentence and read to the end")

// The speed chosen is kept for the next visit.
await page.reload()
await button("Speed, 3×").waitFor()
console.log("the speed is kept")
await page.evaluate(() => localStorage.removeItem("reader-speed"))
await page.reload()
await button("Speed, 1×").waitFor()
await page
  .getByRole("button", { name: "Voices: Heart", exact: true })
  .waitFor({ timeout: 120_000 })
await page.getByLabel("Text to read aloud").fill(text)

// The keyboard starts a reading, and Escape stops it.
await page.evaluate(() => (window.played = 0))
await page.getByLabel("Text to read aloud").press("ControlOrMeta+Enter")
await page.getByText("Sentence 1 of 3").waitFor({ timeout: 120_000 })
await page.keyboard.press("Escape")
await page.locator('[data-status="ready"]').waitFor({ timeout: 10_000 })
// Speech is handed to the browser well ahead of what is heard, so what
// shows that the reading stopped is the audio clock standing still and the
// highlights gone. The clock stops a moment after it is told to.
await page
  .waitForFunction(() => window.audio.state === "suspended", null, {
    timeout: 5000,
  })
  .catch(() => undefined)
const stopped = await page.evaluate(() => ({
  audio: window.audio.state,
  lit: CSS.highlights.has("reader-word"),
}))
console.log(`stopped from the keyboard, audio ${stopped.audio}`)
if (stopped.audio !== "suspended" || stopped.lit) {
  fail("Escape did not stop the reading")
}

const again = await visit()
await page
  .getByRole("button", { name: "Voices: Heart", exact: true })
  .waitFor({ timeout: 120_000 })
const others = [...origins].filter((origin) => origin !== own_origin)
console.log(`status on return: ${again.replaceAll("\n", " ")}`)
if (others.length > 0) {
  fail(`a return visit reached other servers: ${others.join(", ")}`)
} else {
  console.log("a return visit reached no other server")
}

if (errors.length > 0) fail(`errors: ${errors.join(" | ")}`)
await context.close()
own?.close()
