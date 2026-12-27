// The browser extension, from its build (pnpm build:extension first), in
// Chromium with the extension loaded: a press of its button reads the page
// from what is in sight, with the app's bar, keys and highlights over the
// page's own text; a click, a selection, the speeds, following, also in a
// part of a page that scrolls by itself; its settings page and the voices;
// one reading at a time across tabs; pages it cannot read; and that it leaves
// nothing in a page behind. What it reads of a page is ./extension-text.mjs.
//   node test/extension.mjs
//   SHOTS=1                        also pictures, in ./test/shots/
import {
  bar,
  check,
  context,
  finish,
  frame,
  id,
  left,
  lit,
  open,
  press,
  reads,
  same,
  seen,
  shot,
  site,
  watch,
  worker,
} from "./extension-context.mjs"
import { checkHover } from "./hover.mjs"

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
const counted = await bar(page).locator("output").innerText()
check(counted.includes("of 27"), `the bar counts the sentences (${counted})`)
// Where the reading is among all of the page's sentences, and the times.
const count = async () => {
  const said = await bar(page).locator("output").innerText()
  const [, at, of] = /Sentence (\d+) of (\d+)/.exec(said) ?? []
  return { at: Number(at), of: Number(of), said }
}
check(
  /\d+ \/ 27 · <?\d+m read · <?\d+m left/.test(counted),
  "and says how long was read and how long is left"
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

// The mouse over the text, and in the white beside it. The menu keeps the
// keys until it has gone.
await menu.waitFor({ state: "detached" })
await page.keyboard.press("Space")
await bar(page).getByRole("button", { name: "Resume" }).waitFor()
await page.evaluate(() => scrollTo(0, 0))
await page.waitForTimeout(400)
const climbed = page.getByText("The keeper climbed the stairs at dusk")
const { white, letter } = await checkHover(page, climbed, check)
const before = await lit(page)
await page.mouse.click(...white)
await page.waitForTimeout(300)
check(
  (await bar(page).getByRole("button", { name: "Resume" }).isVisible()) &&
    (await lit(page)).sentence === before.sentence,
  "a click in the white reads nothing"
)
await page.mouse.move(letter.left + 2, letter.top + 8)
const rested = () =>
  page.evaluate(
    () =>
      CSS.highlights.get("reader-hover")?.values().next().value?.cloneContents()
        .textContent ?? null
  )
const first = await rested()
await page.evaluate(() => scrollBy(0, 74))
await page.waitForTimeout(150)
check(
  first !== null && (await rested()) !== first,
  "what is lit up is what the page brings under a resting mouse"
)
await page.evaluate(() => scrollTo(0, 0))
await page.keyboard.press("Space")
await bar(page).getByRole("button", { name: "Pause" }).waitFor()

// A click on a sentence.
await page
  .getByText("On the third night the wind turned.")
  .click({ position: { x: 30, y: 8 } })
await reads(page, "On the third night the wind turned.")
check(true, "a click reads from the sentence clicked")
await page.waitForFunction(() =>
  document
    .querySelector("reader-extension")
    ?.shadowRoot.querySelector("output")
    ?.textContent.includes("Sentence")
)
const clicked = await count()
check(
  clicked.at > 5 && clicked.of === 27,
  `which keeps its place in the page's count (${clicked.said})`
)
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

// However the page was left, one press brings the reading back at once.
const back = []
for (const by of [400, 1500, -900]) {
  await page.mouse.wheel(0, by)
  await follow.waitFor()
  // While the page may still be on its way.
  await page.evaluate(() => {
    window.pressed = null
    addEventListener(
      "click",
      () => {
        window.pressed = performance.now()
        const look = () => {
          const range = CSS.highlights.get("reader-word")?.values().next().value
          const top = range?.getBoundingClientRect().top ?? -1
          if (top >= 48 && top < innerHeight / 2) {
            window.back = performance.now() - window.pressed
          } else {
            requestAnimationFrame(look)
          }
        }
        window.back = null
        look()
      },
      { capture: true, once: true }
    )
  })
  await follow.click()
  await page.waitForFunction(() => window.back !== null)
  back.push(Math.round(await page.evaluate(() => window.back)))
}
check(
  back.every((took) => took < 500),
  `Follow reading brings the word back at once (${back.join(", ")} ms)`
)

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
await bar(page)
  .getByText(/Sentence \d+ of/)
  .waitFor({ state: "attached" })
const scrolled = await count()
check(
  scrolled.at > 20 && scrolled.of === 27,
  `and counted from the top of the page (${scrolled.said})`
)
await page.keyboard.press("ArrowLeft")
await page.waitForFunction(
  (was) =>
    document
      .querySelector("reader-extension")
      ?.shadowRoot.querySelector("output")
      ?.textContent.includes(`Sentence ${was - 1} of 27`),
  scrolled.at
)
check(true, "a step back from there goes on counting down")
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

// The settings, in the page Chrome links to. Those that open out of the bar
// are ./extension-settings.mjs.
const settings = await context.newPage()
await settings.goto(`chrome-extension://${id}/options.html`)
watch(settings, "settings")
await settings.getByRole("heading", { name: "Reader", exact: true }).waitFor()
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

await finish()
