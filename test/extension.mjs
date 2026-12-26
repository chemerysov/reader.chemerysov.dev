// The browser extension, from its build (pnpm build:extension first), in
// Chromium with the extension loaded: what it reads of a page and what it
// leaves out; a press of its button reads the page from what is in sight,
// with the app's bar, keys and highlights over the page's own text; a click,
// a selection, the speeds, following, also in a part of a page that scrolls
// by itself; its settings page and the voices; one reading at a time across
// tabs; pages it cannot read; and that it leaves nothing in a page behind.
// Nothing it plays is heard.
//   node test/extension.mjs
//   SHOTS=1                        also pictures, in ./test/shots/
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { chromium } from "playwright"
import { build } from "vite"

import { serve } from "../tools/serve.mjs"
import { muted } from "./silence.mjs"

function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}
const check = (ok, message) =>
  ok ? console.log(`ok  ${message}`) : fail(message)
const same = (got, wanted, message) => {
  check(got === wanted, message)
  if (got !== wanted) {
    console.log(`     got    ${JSON.stringify(got)}`)
    console.log(`     wanted ${JSON.stringify(wanted)}`)
  }
}

const site = await serve("test/fixtures/extension")
const errors = []
const watch = (page, name) => {
  page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`))
  page.on("console", (message) => {
    // A page without an icon of its own asks for one in vain.
    if (message.type() === "error" && !message.text().includes("404")) {
      errors.push(`${name}: ${message.text()}`)
    }
  })
}

// What is read of a page, by the extension's own code run in the page.

const made = await build({
  configFile: false,
  logLevel: "silent",
  resolve: {
    alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  },
  build: {
    write: false,
    minify: false,
    lib: {
      entry: fileURLToPath(
        new URL("../extension/src/page-text.ts", import.meta.url)
      ),
      formats: ["iife"],
      name: "ReaderPage",
    },
  },
})
const code = (Array.isArray(made) ? made[0] : made).output[0].code

const READ = {
  article: [
    "The lighthouse keeper",
    "By Mara Lindqvist",
    "The keeper climbed the stairs at dusk, as he had every evening for thirty years. The lamp was already warm. He trimmed the wick and watched the sea.",
    'Dr. Hale had written to him in March. "Come to the mainland," the letter said. He never answered.',
    "The storm",
    "On the third night the wind turned. Waves broke over the rock (as they had in 1912) and the glass shook.",
    "First he lit the lamp.",
    "Then he rang the bell.",
    "A note on the text",
    "Year: 1910; Ships: 412; Wrecks: 3.",
    "Year: 1911; Ships: 398; Wrecks: 1.",
    "lamp.light()",
    "bell.ring()",
    "By morning the sea was calm. The keeper slept.",
    "Far below the fold there is one more paragraph. It ends the story.",
  ],
  plain: [
    "Harbour notes",
    "The tide tables are printed each spring.",
    "They are free at the harbour office.",
    "High water: 06:12.",
    "Low water: 12:31.",
    "Boats under ten metres moor on the east wall.",
    "Larger boats ask the harbour master.",
    "Fuel is sold on weekdays.",
    "A long list of links follows, which is a menu whatever it is called:",
    "That is all for this week.",
  ],
  links: [
    "A new light for the northern rock.",
    "Why fog signals fell silent.",
    "The last keeper retires.",
    "Charts of the outer banks, redrawn.",
    "A lens made in 1870 goes on show.",
    "Storm season starts early.",
    "How a lamp is trimmed.",
  ],
  empty: [],
}

{
  const browser = await chromium.launch(muted.chromium)
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  watch(page, "text")
  for (const [name, wanted] of Object.entries(READ)) {
    await page.goto(`${site.url}/${name}.html`)
    await page.evaluate(code)
    const { spoken, mapped } = await page.evaluate(() => {
      const read = window.ReaderPage.readPage()
      return {
        spoken: read.spoken,
        // Every run is at its place in what is read, letter for letter.
        mapped: read.runs.every(
          (run) =>
            read.spoken
              .slice(run.at, run.at + run.node.length)
              .replace(/\s/g, " ") === run.node.data.replace(/\s/g, " ")
        ),
      }
    })
    const lines = spoken
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter((line) => line !== "")
    same(lines.join("\n"), wanted.join("\n"), `${name}: what is read`)
    check(mapped, `${name}: every run is at its place`)
  }
  await page.goto(`${site.url}/article.html`)
  await page.evaluate(code)
  const top = await page.evaluate(() => {
    const { ReaderPage } = window
    const read = ReaderPage.readPage()
    const at = ReaderPage.firstInSight(read, ReaderPage.covered())
    document
      .querySelector("article > p:last-child")
      .scrollIntoView({ block: "center" })
    const lower = ReaderPage.firstInSight(read, ReaderPage.covered())
    return {
      covered: ReaderPage.covered(),
      first: read.spoken.slice(at, at + 21),
      lower: read.spoken.slice(lower, lower + 14),
    }
  })
  same(top.covered, 56, "the header that stays is measured")
  same(
    top.first,
    "The lighthouse keeper",
    "a page at its top starts at its start"
  )
  same(
    top.lower,
    "Far below the ",
    "a page scrolled starts at what is in sight"
  )
  await browser.close()
}

// The extension itself. The copy loaded asks this check's own server for the
// models, as the site's checks do, so that none is downloaded twice.

const copy = resolve("node_modules/.cache/reader-extension/build")
await rm(copy, { recursive: true, force: true })
await mkdir(copy, { recursive: true })
await cp("extension/dist", copy, { recursive: true })
const HUB = "https://huggingface.co/"
for (const dir of [copy, join(copy, "assets")]) {
  for (const name of await readdir(dir)) {
    if (name.endsWith(".js")) {
      const script = await readFile(join(dir, name), "utf8")
      if (script.includes(HUB)) {
        await writeFile(
          join(dir, name),
          script.replaceAll(HUB, `${site.url}/__models/${HUB}`)
        )
      }
    }
  }
}
const manifest = JSON.parse(await readFile(join(copy, "manifest.json"), "utf8"))
manifest.content_security_policy.extension_pages =
  manifest.content_security_policy.extension_pages.replace(
    "connect-src 'self'",
    `connect-src 'self' ${site.url}`
  )
await writeFile(join(copy, "manifest.json"), JSON.stringify(manifest))

const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  viewport: { width: 1200, height: 800 },
  args: [
    ...muted.chromium.args,
    `--disable-extensions-except=${copy}`,
    `--load-extension=${copy}`,
    // Lets the toolbar button be pressed as a person presses it.
    "--enable-unsafe-extension-debugging",
  ],
})
context.setDefaultTimeout(20_000)
const worker =
  context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"))
const id = worker.url().split("/")[2]
const control = await context.browser().newBrowserCDPSession()

// The smallest voice, on the processor, which every machine has.
const options = await context.newPage()
watch(options, "settings")
await options.goto(`chrome-extension://${id}/options.html`)
await options.evaluate(() =>
  localStorage.setItem(
    "reader-settings",
    JSON.stringify({ voice: { model: "kitten-nano", voice: "eleanor" } })
  )
)
await options.close()

/** Presses the extension's toolbar button over a page. */
async function press(page) {
  await page.bringToFront()
  const { targetInfos } = await control.send("Target.getTargets", {
    filter: [{ type: "tab" }],
  })
  const tab = targetInfos.find((target) => target.url === page.url())
  await worker.evaluate(() => 1)
  await control.send("Extensions.triggerAction", {
    id,
    targetId: tab.targetId,
  })
}

async function open(name) {
  const page = await context.newPage()
  watch(page, name)
  await page.goto(`${site.url}/${name}.html`)
  return page
}

const frame = (page) => page.locator("reader-extension")
// The bar and what floats over it, which has no box of its own.
const bar = (page) => frame(page)
const lit = (page) =>
  page.evaluate(() => {
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- All of this is sent to the page as one piece.
    const text = (name) =>
      CSS.highlights
        .get(name)
        ?.values()
        .next()
        .value?.cloneContents()
        .textContent.replace(/\s+/g, " ") ?? null
    return { word: text("reader-word"), sentence: text("reader-sentence") }
  })
const reads = (page, sentence) =>
  page.waitForFunction(
    (wanted) =>
      CSS.highlights
        .get("reader-sentence")
        ?.values()
        .next()
        .value?.cloneContents()
        .textContent.replace(/\s+/g, " ")
        .startsWith(wanted) === true,
    sentence
  )
const seen = (page) =>
  page.evaluate(() => {
    const range = CSS.highlights.get("reader-word")?.values().next().value
    const box = range?.getBoundingClientRect()
    return box !== undefined && box.top >= 0 && box.bottom <= innerHeight - 80
  })
const left = (page) =>
  page.evaluate(() => ({
    frame: document.querySelector("reader-extension") !== null,
    sheets: document.adoptedStyleSheets.length,
    highlights: CSS.highlights.size,
    fonts: document.fonts.size,
  }))
const shot = async (page, name) => {
  if (process.env.SHOTS) {
    await mkdir("test/shots", { recursive: true })
    await page.screenshot({ path: `test/shots/extension-${name}.png` })
  }
}

// A reading of a page, from its top.

const page = await open("article")
const asked = []
page.on("request", (request) => asked.push(request.url()))
same((await left(page)).frame, false, "nothing is in a page before a press")

// The words lit up, one after another, from the first.
await page.evaluate(() => {
  window.words = []
  const look = () => {
    const word = CSS.highlights
      .get("reader-word")
      ?.values()
      .next()
      .value?.cloneContents().textContent
    if (word !== undefined && word !== "" && window.words.at(-1) !== word) {
      window.words.push(word)
    }
    requestAnimationFrame(look)
  }
  look()
})
await press(page)
await bar(page).getByRole("button", { name: "Stop" }).waitFor()
await reads(page, "The lighthouse keeper")
check(true, "a press reads the page from its start")
await shot(page, "reading")
await reads(page, "The keeper climbed the stairs")
await page.waitForFunction(() => window.words.length >= 12)
same(
  (await page.evaluate(() => window.words.slice(0, 12))).join(" "),
  "The lighthouse keeper By Mara Lindqvist The keeper climbed the stairs at",
  "every word is lit up in its turn"
)
check(
  (await bar(page).locator("output").innerText()).includes("of 22"),
  "the bar counts the sentences"
)
const fonts = await page.evaluate(() => {
  const button = document
    .querySelector("reader-extension")
    .shadowRoot.querySelector("button")
  const style = getComputedStyle(button)
  return {
    family: style.fontFamily,
    loaded: document.fonts.check("12px 'Inter Variable'"),
  }
})
check(
  fonts.family.includes("Inter Variable") && fonts.loaded,
  "the bar is set in Reader's typeface"
)

// Keys.
await page.keyboard.press("Space")
await bar(page).getByRole("button", { name: "Resume" }).waitFor()
const paused = await lit(page)
await page.waitForTimeout(700)
same((await lit(page)).word, paused.word, "Space pauses the reading")
await page.keyboard.press("Space")
await bar(page).getByRole("button", { name: "Pause" }).waitFor()
check(true, "Space resumes it")
await page.keyboard.press("ArrowRight")
await page.keyboard.press("ArrowRight")
await page.waitForFunction(
  (was) =>
    CSS.highlights
      .get("reader-sentence")
      ?.values()
      .next()
      .value?.cloneContents()
      .textContent.replace(/\s+/g, " ") !== was,
  paused.sentence
)
check(true, "the arrows step from sentence to sentence")
await page.keyboard.press(".")
await bar(page).getByRole("button", { name: "Speed, 1.25×" }).waitFor()
await page.keyboard.press(",")
await bar(page).getByRole("button", { name: "Speed, 1×" }).waitFor()
check(true, "the comma and the full stop change the speed")

// The bar's own controls, which float in its frame.
await bar(page).getByRole("button", { name: "Next sentence" }).hover()
await frame(page).locator("[data-slot=tooltip-content]").waitFor()
check(true, "a button of the bar says what it is")
await bar(page)
  .getByRole("button", { name: /^Speed/ })
  .click()
const menu = frame(page).getByRole("menu")
await menu.waitFor()
await page.waitForTimeout(300)
const drawn = await menu.evaluate((element) => {
  const style = getComputedStyle(element)
  return (
    style.boxShadow !== "none" && style.backgroundColor !== "rgba(0, 0, 0, 0)"
  )
})
check(drawn, "the speeds open as a menu with its ground and shadow")
await shot(page, "speeds")
await menu.getByRole("menuitemradio", { name: "2×", exact: true }).click()
await bar(page).getByRole("button", { name: "Speed, 2×" }).waitFor()
check(true, "a speed is chosen in the menu")

// A click on a sentence.
await page
  .getByText("On the third night the wind turned.")
  .click({ position: { x: 30, y: 8 } })
await reads(page, "On the third night the wind turned.")
check(true, "a click reads from the sentence clicked")
await page.waitForFunction(() => {
  const range = CSS.highlights.get("reader-word")?.values().next().value
  return range !== undefined && range.cloneContents().textContent !== ""
})
check(await seen(page), "the word being heard is in sight")

// Scrolling away, and back.
await page.keyboard.press("Space")
await page.mouse.move(600, 300)
await page.mouse.wheel(0, -500)
await page.keyboard.press("Space")
const follow = bar(page).getByRole("button", { name: "Follow reading" })
await follow.waitFor()
check(true, "scrolling away offers to follow the reading")
await page.keyboard.press("f")
await follow.waitFor({ state: "hidden" })
check(true, "F follows it again")

// A selection.
await page.keyboard.press("Space")
await page.evaluate(() => {
  const paragraph = [...document.querySelectorAll("p")].find((each) =>
    each.textContent.includes("Dr. Hale")
  )
  const range = new Range()
  const at = paragraph.firstChild.data.indexOf("Hale")
  range.setStart(paragraph.firstChild, at)
  range.setEnd(paragraph.firstChild, at + 33)
  getSelection().removeAllRanges()
  getSelection().addRange(range)
  paragraph.scrollIntoView({ block: "center" })
})
const offer = frame(page).getByRole("button", { name: /Read selection/ })
await offer.waitFor()
const beside = await page.evaluate(() => {
  const selected = getSelection().getRangeAt(0).getBoundingClientRect()
  const button = [
    ...document
      .querySelector("reader-extension")
      .shadowRoot.querySelectorAll("button"),
  ]
    .find((each) => each.textContent.includes("Read selection"))
    .getBoundingClientRect()
  return (
    Math.abs(button.bottom - selected.top) < 16 &&
    button.left < selected.right &&
    button.right > selected.left
  )
})
check(beside, "a selection offers to be read, above it")
await shot(page, "selection")
await page.keyboard.press("Enter")
await reads(page, "Hale had written to him in March.")
check(true, "Enter reads the selection")
await frame(page).waitFor({ state: "detached" })
same(
  JSON.stringify(await left(page)),
  JSON.stringify({ frame: false, sheets: 0, highlights: 0, fonts: 0 }),
  "the reading over, nothing is left in the page"
)

// From what is in sight, and the button a second time.
await page.evaluate(() =>
  document
    .querySelector("article > p:last-child")
    .scrollIntoView({ block: "center" })
)
await press(page)
await reads(page, "Far below the fold there is one more paragraph.")
check(true, "a page scrolled is read from what is in sight")
await press(page)
await frame(page).waitFor({ state: "detached" })
check(true, "the button pressed again ends the reading")

// Escape, and what is selected when the button is pressed.
await page.evaluate(() => {
  const heading = document.querySelector("h2")
  getSelection().selectAllChildren(heading)
  heading.scrollIntoView({ block: "center" })
})
await press(page)
await reads(page, "The storm")
await frame(page).waitFor({ state: "detached" })
check(true, "a press with text selected reads the selection")
await page.evaluate(() => {
  getSelection().removeAllRanges()
  scrollTo(0, 0)
})
await press(page)
await reads(page, "The lighthouse keeper")
await page.keyboard.press("Escape")
await frame(page).waitFor({ state: "detached" })
check(true, "Escape ends the reading")
check(
  asked.every((url) => url.startsWith(site.url)),
  "the page itself asks no other server for anything"
)

// The player's page closed under a paused reading.
await press(page)
await reads(page, "The lighthouse keeper")
await page.keyboard.press("ArrowRight")
await page.keyboard.press("ArrowRight")
await reads(page, "The keeper climbed the stairs")
await page.keyboard.press("Space")
await bar(page).getByRole("button", { name: "Resume" }).waitFor()
await worker.evaluate(() => chrome.offscreen.closeDocument())
await page.waitForTimeout(500)
check(
  await bar(page).getByRole("button", { name: "Resume" }).isVisible(),
  "a paused reading outlasts the player's page"
)
await page.keyboard.press("Space")
await bar(page).getByRole("button", { name: "Pause" }).waitFor()
await reads(page, "The keeper climbed the stairs")
check(true, "and goes on from its sentence when it is resumed")

// The settings, from the bar.
const [settings] = await Promise.all([
  context.waitForEvent("page"),
  bar(page).getByRole("button", { name: "Voices and settings" }).click(),
])
watch(settings, "settings")
await settings.getByRole("heading", { name: "Reader", exact: true }).waitFor()
check(
  settings.url() === `chrome-extension://${id}/options.html`,
  "the bar's gear opens the settings"
)
await shot(settings, "settings")
await settings.getByRole("switch", { name: "Highlight the word" }).click()
await page.bringToFront()
await page.waitForFunction(
  () => (CSS.highlights.get("reader-word")?.size ?? 0) === 0
)
check(
  (await lit(page)).sentence !== null,
  "a setting changed there holds in the page being read"
)
await settings.getByRole("switch", { name: "Highlight the word" }).click()

// The voices.
await settings.bringToFront()
await settings.getByRole("button", { name: /Eleanor/ }).click()
const voices = settings.getByRole("dialog")
await voices.getByRole("heading", { name: "Voices" }).waitFor()
await shot(settings, "voices")
await voices.getByRole("button", { name: "Listen" }).click()
await voices.getByRole("button", { name: "Stop" }).waitFor()
check(true, "a voice is heard in the settings")
await frame(page).waitFor({ state: "detached" })
check(true, "which ends the reading of the page")
await voices.getByRole("button", { name: "Stop" }).click()
await voices.getByRole("button", { name: "Listen" }).waitFor()
await settings.keyboard.press("Escape")
await settings.close()

// One reading at a time.
const other = await open("night")
await press(page)
await reads(page, "The lighthouse keeper")
await press(other)
await reads(other, "Night watch")
await frame(page).waitFor({ state: "detached" })
check(true, "a reading in another tab ends the one in this")

// Light letters on a dark ground.
await other.waitForFunction(
  () => (CSS.highlights.get("reader-word")?.size ?? 0) > 0
)
const strength = (target) =>
  target.evaluate(() => {
    const range = CSS.highlights.get("reader-word").values().next().value
    const color = getComputedStyle(
      range.startContainer.parentElement,
      "::highlight(reader-word)"
    ).backgroundColor
    return Number(/\/\s*([\d.]+)\)$/.exec(color)?.[1] ?? 1)
  })
const dark = await strength(other)
check(dark > 0.7, `a word is lit strongly on a dark page (${dark})`)
same(
  await frame(other).evaluate((host) => host.dataset.theme),
  "dark",
  "the bar is dark on a dark page"
)
await shot(other, "dark")
await other.close()
await page.bringToFront()
await press(page)
await reads(page, "The lighthouse keeper")
await page.waitForFunction(
  () => (CSS.highlights.get("reader-word")?.size ?? 0) > 0
)
const light = await strength(page)
check(light < 0.3, `and thinly on a light one (${light})`)
same(
  await frame(page).evaluate((host) => host.dataset.theme),
  "light",
  "and light on a light one"
)
await page.close()

// A part of a page that scrolls by itself.
const pane = await open("pane")
await press(pane)
await reads(pane, "The log")
for (let i = 0; i < 24; i++) {
  await pane.keyboard.press("ArrowRight")
}
await pane.waitForFunction(
  () => document.querySelector(".pane").scrollTop > 200
)
check(true, "a part of a page that scrolls by itself follows the reading")
await pane.waitForFunction(() => {
  const range = CSS.highlights.get("reader-word")?.values().next().value
  const box = range?.getBoundingClientRect()
  return box !== undefined && box.top >= 0 && box.bottom <= innerHeight - 80
})
check(true, "with the word being heard in sight")
await shot(pane, "pane")
await pane.close()

// Pages with nothing to read.
const links = await open("links")
await press(links)
await reads(links, "A new light for the northern rock")
check(true, "a page of links is read as it is")
await links.close()
const empty = await open("empty")
await press(empty)
await bar(empty).getByText("No text to read on this page").waitFor()
check(true, "a page without text says so")
await empty.close()
const own = await context.newPage()
await own.goto("chrome://version/")
await press(own)
const badge = await worker.evaluate(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  await new Promise((done) => setTimeout(done, 500))
  return chrome.action.getBadgeText({ tabId: tab.id })
})
same(badge, "!", "a page of the browser's own is marked as not read")
await own.close()

check(errors.length === 0, "no errors in the pages")
for (const error of errors) {
  console.log(`     ${error}`)
}

await context.close()
site.close()
