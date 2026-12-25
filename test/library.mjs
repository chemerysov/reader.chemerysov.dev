// What the app keeps and lets the reader set, from the build (pnpm build
// first): a text is kept and comes back with the page, a reading goes on from
// where it stopped, the library opens, starts and removes texts, the settings
// change the page and stay, a voice chosen in the voices reads, also when it
// is chosen in the middle of a reading, a text in a language the voice was
// not made for is said so, with a voice that speaks it one press away, and a
// downloaded voice is removed. Nothing it plays is heard.
//   node test/library.mjs          ENGINE=webkit or firefox for those
import { serve } from "../tools/serve.mjs"
import { open } from "./voices.mjs"

const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const { context, page, errors } = await open({ settings: {} })

function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}
const check = (ok, message) =>
  ok ? console.log(`ok  ${message}`) : fail(message)
const button = (name) => page.getByRole("button", { name })
const field = page.getByLabel("Text to read aloud")
const view = page.getByLabel("Text", { exact: true })
const stored = () =>
  page.evaluate(() => JSON.parse(localStorage.getItem("reader-settings")))

const first =
  "# A kept text\n\nThe first sentence is here. The second one follows it. The third one is a little longer than the others. The fourth ends the text."
const second = "Another text altogether. It has two sentences."

// The app opens on the library, which starts a text.
await page.goto(`${base}/app/`, { waitUntil: "load" })
await page.getByRole("heading", { name: "Library" }).waitFor()
await page
  .locator('button[data-status]:not([data-status="starting"])')
  .waitFor()
await page.getByRole("button", { name: /^New text/ }).click()
await field.waitFor()
check(
  new URL(page.url()).pathname === "/app/new",
  "the app opens on the library, and a new text has an address of its own"
)

// A text is kept a moment after it is pasted, gets an address of its own
// then, and comes back with the page.
await field.fill(first)
await page.waitForFunction(() => /^\/app\/text\/\d+$/.test(location.pathname))
const address = new URL(page.url()).pathname
await page.reload({ waitUntil: "load" })
await view.waitFor()
check(
  (await view.innerText()).includes("The fourth ends the text."),
  `a kept text has an address of its own, and comes back with the page (${address})`
)

// A reading stopped part of the way goes on from there.
await button("Read aloud").click()
await page.getByText(/Sentence 3 of 5/).waitFor({ timeout: 600_000 })
await page.keyboard.press("Escape")
await button("Continue").waitFor()
await page.reload({ waitUntil: "load" })
await button("Continue").waitFor()
await button("Continue").click()
await page.getByText(/Sentence 1 of 3/).waitFor({ timeout: 120_000 })
check(true, "a reading goes on from where it stopped, after a reload too")
await page.locator('[data-status="ready"]').waitFor({ timeout: 120_000 })
await button("Read aloud").waitFor()
check(true, "a reading that ran to its end starts over the next time")

// The library lists the texts, opens them, and starts and removes them.
await page.keyboard.press("n")
await field.fill(second)
await page.waitForTimeout(1200)
await page.getByRole("link", { name: "Reader" }).click()
await page.getByRole("heading", { name: "Library" }).waitFor()
const library = page.getByRole("list", { name: "Texts" })
check(
  new URL(page.url()).pathname === "/app/",
  "the library is the app's first page"
)
// The list is drawn a moment after the heading.
await library.locator("li").nth(1).waitFor()
const titles = await library.locator("li > button:first-child").allInnerTexts()
check(
  titles.length === 2 &&
    titles[0].includes("Another text altogether.") &&
    titles[1].includes("A kept text"),
  `the library lists the texts, the latest first (${titles.length})`
)
check(
  (await library.getByText("100% read").count()) === 1,
  "a text read to its end says so"
)
await library.getByText("A kept text").click()
await view.getByText("The fourth ends the text.").waitFor()
check(
  new URL(page.url()).pathname === address &&
    (await view.innerText()).includes("The fourth ends the text."),
  "the library opens a text at its address"
)
// Back and forward go between the library and the text.
await page.goBack()
await page.getByRole("heading", { name: "Library" }).waitFor()
await page.goForward()
await view.waitFor()
check(
  (await view.innerText()).includes("The fourth ends the text."),
  "the browser's back and forward go between the library and a text"
)
// The library's address of before leads to it still.
await page.goto(`${base}/app/library`, { waitUntil: "load" })
await page.getByRole("heading", { name: "Library" }).waitFor()
check(
  new URL(page.url()).pathname === "/app/",
  "the library's old address leads to it"
)
await library.getByRole("button", { name: /^Remove Another text/ }).click()
await library.getByRole("button", { name: "Remove", exact: true }).click()
await page.waitForFunction(
  () => document.querySelectorAll('ul[aria-label="Texts"] li').length === 1
)
check(true, "the library removes a text")
// The address of a text that is gone leads to the library.
await page.goto(`${base}/app/text/987`, { waitUntil: "load" })
await page.getByRole("heading", { name: "Library" }).waitFor()
check(
  new URL(page.url()).pathname === "/app/",
  "the address of a text that is gone leads to the library"
)
// Text pasted over the library is a new text. Firefox hands a paste made by
// a script no data, so there a script cannot check it.
const pasted = await page.evaluate(() => {
  const data = new DataTransfer()
  data.setData("text/plain", "Pasted over the library. It is read at once.")
  const event = new ClipboardEvent("paste", {
    clipboardData: data,
    bubbles: true,
  })
  if (event.clipboardData?.getData("text/plain") === "") {
    return false
  }
  document.dispatchEvent(event)
  return true
})
if (pasted) {
  await view.waitFor()
  check(
    (await view.innerText()).includes("Pasted over the library."),
    "text pasted over the library opens as a new text"
  )
  await page.waitForFunction(() => /^\/app\/text\/\d+$/.test(location.pathname))
  await page.getByRole("link", { name: "Reader" }).click()
  await library.getByRole("button", { name: /^Remove Pasted over/ }).click()
  await library.getByRole("button", { name: "Remove", exact: true }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('ul[aria-label="Texts"] li').length === 1
  )
} else {
  console.log("    a paste over the library is not checked in this browser")
}
await library.getByText("A kept text").click()
await view.waitFor()

// The settings change the page, and stay.
await button("Settings").click()
await page.getByRole("heading", { name: "Settings" }).waitFor()
const choose = (label, option) =>
  page
    .getByRole("group", { name: label })
    .getByRole("button", { name: option, exact: true })
    .click()
await choose("Theme", "Dark")
check(
  (await page.evaluate(() => document.documentElement.dataset.theme)) ===
    "dark",
  "the theme is set at once"
)
await choose("Typeface", "Serif")
await page.getByRole("switch", { name: "Keep texts" }).click()
await page.reload({ waitUntil: "load" })
const kept = await stored()
check(
  kept.theme === "dark" &&
    kept.typeface === "serif" &&
    kept.keepTexts === false &&
    (await page.evaluate(() => document.documentElement.dataset.theme)) ===
      "dark",
  "the settings stay, and the theme is set before the page is drawn"
)
await page.goto(`${base}/`, { waitUntil: "load" })
check(
  (await page.evaluate(() => document.documentElement.dataset.theme)) ===
    "dark",
  "the pages outside the app take the theme too"
)
await page.goto(`${base}/app/settings`, { waitUntil: "load" })
await page.getByRole("heading", { name: "Settings" }).waitFor()
check(true, "the settings have an address of their own")
await choose("Theme", "Auto")
await page.getByRole("switch", { name: "Keep texts" }).click()

// A voice chosen in the voices reads.
await button(/^Heart · Kokoro/).click()
const voices = page.getByRole("dialog", { name: "Voices" })
await voices.waitFor()
await voices
  .getByRole("button", { name: /^Eleanor/ })
  .last()
  .click()
await page.keyboard.press("Escape")
await voices.waitFor({ state: "hidden" })
const chosen = await stored()
// With no text open, the settings lead back to the library.
await button("Back to the library").first().click()
await library.getByText("A kept text").click()
await view.getByText("The fourth ends the text.").click()
await page.getByText(/Sentence \d of \d/).waitFor({ timeout: 600_000 })
await page.locator('[data-status="ready"]').waitFor({ timeout: 120_000 })
check(
  chosen.voice.voice === "eleanor" &&
    (await button(/^Voices: Eleanor/).count()) === 1,
  `a voice chosen in the voices reads (${chosen.voice.model})`
)

// A voice chosen while a text is being read takes over from the sentence
// being read, and one chosen while it is paused does when it goes on. What
// is played after that is speech made anew.
const pick = async (name) => {
  await button(/^Voices: /).click()
  await voices.waitFor()
  // The model of the voice now chosen is listed first.
  await voices.getByRole("button", { name }).first().click()
  await page.keyboard.press("Escape")
  await voices.waitFor({ state: "hidden" })
}
const played = () => page.evaluate(() => window.pieces.length)
await view.getByText("A kept text").click()
await page.getByText(/Sentence 2 of \d/).waitFor({ timeout: 600_000 })
await pick(/^Martha/)
await button(/^Voices: Martha/).waitFor({ timeout: 120_000 })
const before = await played()
await page.waitForFunction((count) => window.pieces.length > count, before, {
  timeout: 120_000,
})
check(
  (await button("Pause").count()) === 1 &&
    (await stored()).voice.voice === "martha",
  "a voice chosen during a reading takes over, and the reading goes on"
)
await button("Pause").click()
await pick(/^Otis/)
check(
  (await button(/^Voices: Martha/).count()) === 1,
  "a voice chosen while paused waits for the reading to go on"
)
await button("Resume").click()
await button(/^Voices: Otis/).waitFor({ timeout: 120_000 })
check((await button("Pause").count()) === 1, "and takes over when it does")
await page.keyboard.press("Escape")
await page.locator('[data-status="ready"]').waitFor({ timeout: 120_000 })

// A text in a language the voice was not made for is said so, and a voice
// that speaks it is one press away.
await page.keyboard.press("n")
await field.fill(
  "Читання вголос допомагає краще розуміти довгі та складні тексти."
)
const offer = button(/^Use Supertonic 3/)
await offer.waitFor({ timeout: 10_000 })
check(
  await page.getByText(/was not made for Ukrainian/).isVisible(),
  "a text in a language the voice was not made for is said so"
)
await offer.click()
await offer.waitFor({ state: "hidden" })
check(
  (await stored()).voices.uk?.model === "supertonic",
  "the voice offered becomes the voice for that language"
)
await button("Read aloud").click()
await page.getByText(/Sentence 1 of 1/).waitFor({ timeout: 900_000 })
await page.locator('[data-status="ready"]').waitFor({ timeout: 120_000 })
check(
  (await button(/^Voices: (Fe)?[Mm]ale \d/).count()) === 1,
  "and reads the text"
)

// A downloaded voice is removed from the voices.
const keptFiles = () =>
  page.evaluate(async () => {
    const cache = await caches.open("reader-models")
    return (await cache.keys()).filter((each) =>
      each.url.includes("supertonic")
    ).length
  })
const had = await keptFiles()
await button(/^Voices: /).click()
await voices.waitFor()
await voices
  .getByRole("button", { name: "Remove Supertonic 3 from this browser" })
  .click()
await voices.getByRole("button", { name: "Remove", exact: true }).click()
await voices
  .getByRole("button", { name: "Remove Supertonic 3 from this browser" })
  .waitFor({ state: "hidden" })
check(
  had > 0 && (await keptFiles()) === 0,
  `a downloaded voice is removed from the voices (${had} files)`
)
await page.keyboard.press("Escape")
await voices.waitFor({ state: "hidden" })

// ONNX Runtime's warnings aside, and WebKit's word that a page reloaded
// while its worker was looking for a voice in the cache.
for (const error of errors.filter(
  (e) => !/\[W:onnxruntime|Context is stopped/.test(e)
)) {
  fail(`error: ${error.slice(0, 300)}`)
}
await context.close()
own?.close()
