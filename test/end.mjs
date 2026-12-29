// The end of a reading, from the build (pnpm build first), with audio that
// comes out late, as from wireless headphones: the last words are heard and
// lit before the audio is let go of, and until then the reading is still
// paused, resumed and stepped back in. Nothing it plays is heard.
//   node test/end.mjs          ENGINE=webkit or firefox for those
import { serve } from "../tools/serve.mjs"
import { open } from "./voices.mjs"

const LATE = 0.3
const own = await serve()
const { context, page, errors } = await open({
  settings: { voice: { model: "kitten-nano", voice: "eleanor" } },
})
await context.addInitScript((late) => {
  localStorage.setItem("reader-speed", "3")
  Object.defineProperty(AudioContext.prototype, "outputLatency", {
    configurable: true,
    get: () => late,
  })
  // oxlint-disable-next-line typescript/unbound-method -- Called below with the context as this.
  const { suspend } = AudioContext.prototype
  window.suspended = []
  AudioContext.prototype.suspend = function () {
    window.suspended.push(this.currentTime)
    return suspend.call(this)
  }
  window.lit = new Set()
  const look = () => {
    const range = CSS.highlights?.get("reader-word")?.values().next().value
    if (range !== undefined) {
      window.lit.add(range.cloneContents().textContent)
    }
    requestAnimationFrame(look)
  }
  look()
}, LATE)
const check = (ok, message) => {
  console.log(`${ok ? "ok " : "FAIL"} ${message}`)
  if (!ok) {
    process.exitCode = 1
  }
}
const button = (name) => page.getByRole("button", { name })
const over = button(/^(?:Read aloud|Continue)/)

/** Reads a text to where the clock has passed its last sound. */
async function toTheEnd() {
  await page.goto(`${own.url}/app/new`, { waitUntil: "load" })
  await page
    .getByLabel("Text to read aloud")
    .fill("The boats left the harbour.\n\nThey came back.\n\nThank you.")
  await over.click()
  await page.waitForFunction(
    () => {
      const last = window.pieces.at(-1)
      return (
        window.pieces.length === 3 &&
        window.audio.currentTime >= last.at + last.seconds
      )
    },
    null,
    { timeout: 100_000 }
  )
}
const after = () =>
  page.evaluate(() => {
    const last = window.pieces.at(-1)
    return window.suspended.at(-1) - last.at - last.seconds
  })

await toTheEnd()
await over.waitFor({ timeout: 10_000 })
const rest = await after()
check(rest >= LATE, `the audio runs on for ${rest.toFixed(2)} s after its end`)
check(rest < LATE + 1, "and no longer than a moment")
const lit = await page.evaluate(() => [...window.lit])
check(lit.at(-1) === "you", `the last word is lit (${lit.slice(-2).join(" ")})`)

await toTheEnd()
await page.keyboard.press("Space")
await page.waitForTimeout(1500)
check((await button("Resume").count()) === 1, "it pauses before it is over")
if ((await button("Resume").count()) === 1) {
  await page.keyboard.press("Space")
  await over.waitFor({ timeout: 10_000 })
  check((await after()) >= LATE, "and ends once it is resumed")
}

await toTheEnd()
await page.keyboard.press("ArrowLeft")
const back = await page
  .waitForFunction(
    () =>
      CSS.highlights
        ?.get("reader-sentence")
        ?.values()
        .next()
        .value?.cloneContents()
        .textContent.startsWith("They"),
    null,
    { timeout: 3000 }
  )
  .catch(() => null)
check(back !== null, "a step back goes to the sentence before the last")
if (back !== null) {
  await over.waitFor({ timeout: 10_000 })
  check((await after()) >= LATE, "and the reading runs to its end again")
}

for (const error of errors.filter((e) => !e.includes("[W:onnxruntime"))) {
  check(false, `error: ${error.slice(0, 300)}`)
}
await context.close()
own.close()
