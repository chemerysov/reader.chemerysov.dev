// The settings of the browser extension as its bar opens up to hold them on
// the page being read, in Chromium with the extension loaded (pnpm
// build:extension first): they open in the page and close again, a switch
// holds at once, the page behind stays where it is, a voice is tried and
// chosen, and the reading goes on from its sentence.
//   node test/extension-settings.mjs
//   SHOTS=1                        also pictures, in ./test/shots/
import {
  bar,
  check,
  context,
  finish,
  frame,
  id,
  lit,
  open,
  press,
  reads,
  same,
  shot,
} from "./extension-context.mjs"

const page = await open("article")
const button = (name) => bar(page).getByRole("button", { name })
const panel = bar(page).getByRole("region", { name: "Settings" })
const toggle = (name) => panel.getByRole("switch", { name, exact: true })
const isPlaying = () => button("Pause").isVisible()
const sentence = async () => (await lit(page)).sentence

await press(page)
await reads(page, "The keeper climbed the stairs")

// It opens out of the bar, and the reading goes on.
const pages = context.pages().length
await button("Settings").click()
await panel.waitFor()
await page.waitForTimeout(450)
same(context.pages().length, pages, "the gear opens no other page")
check(
  (await isPlaying()) && (await sentence()) !== null,
  "the reading goes on as the settings open"
)
const box = await panel.boundingBox()
const buttons = await button("Pause").boundingBox()
check(
  box.y > 0 && box.y + box.height <= buttons.y && box.width > 400,
  `they stand in the bar, above its buttons (${Math.round(box.width)} × ${Math.round(box.height)})`
)
same(
  await button("Settings").getAttribute("aria-expanded"),
  "true",
  "the gear says that they are open"
)
const line = await page.evaluate(() => {
  const range = CSS.highlights.get("reader-word")?.values().next().value
  return range?.getBoundingClientRect().bottom ?? Infinity
})
check(
  line <= box.y,
  `the line being read is in sight above them (${Math.round(line)}, ${Math.round(box.y)})`
)
await shot(page, "panel")

// In a window that is not high, too.
await page.setViewportSize({ width: 1200, height: 560 })
await page.waitForTimeout(1200)
const low = {
  line: await page.evaluate(
    () =>
      CSS.highlights
        .get("reader-word")
        ?.values()
        .next()
        .value?.getBoundingClientRect().bottom ?? Infinity
  ),
  panel: (await panel.boundingBox()).y,
}
check(
  low.line <= low.panel,
  `and in a low window (${Math.round(low.line)}, ${Math.round(low.panel)})`
)
await page.setViewportSize({ width: 1200, height: 800 })
await page.waitForTimeout(400)

// What is under them stays.
const top = await page.evaluate(() => scrollY)
await page.mouse.move(box.x + 100, box.y + 200)
await page.mouse.wheel(0, 300)
await page.waitForTimeout(400)
check(
  !(await button("Follow reading").isVisible()),
  "scrolling in them does not leave the reading"
)
await page.mouse.wheel(0, 4000)
await page.waitForTimeout(400)
check(
  Math.abs((await page.evaluate(() => scrollY)) - top) < 200,
  "nor scrolls the page, at their end either"
)
await page.mouse.wheel(0, -6000)

// A switch holds at once.
await toggle("Highlight the word").click()
await page.waitForFunction(
  () => (CSS.highlights.get("reader-word")?.size ?? 0) === 0
)
check((await sentence()) !== null, "a switch holds in the page at once")
await toggle("Highlight the word").click()
await page.waitForFunction(() => CSS.highlights.get("reader-word")?.size === 1)

// What is read changes, and the reading goes on from its sentence.
const counted = async () =>
  Number(/of (\d+)/.exec(await bar(page).locator("output").innerText())?.[1])
const was = { count: await counted(), sentence: await sentence() }
await toggle("Text in ( )").click()
await toggle("Captions of figures and tables").click()
await page.waitForTimeout(1500)
const is = { count: await counted(), sentence: await sentence() }
check(
  is.count <= was.count && (await isPlaying()),
  `what is read is changed as it is read (${was.count} sentences, then ${is.count})`
)
check(
  await page
    .evaluate(
      ([one, other]) => {
        const text = document.body.textContent.replace(/\s+/g, " ")
        return [text.indexOf(one), text.indexOf(other)]
      },
      [was.sentence, is.sentence]
    )
    .then(([a, b]) => a >= 0 && b >= a && b - a < 900),
  "from where it was"
)
await toggle("Captions of figures and tables").click()
await toggle("Text in ( )").click()

// Changed while it is paused, it goes on from there by the new text.
await button("Pause").click()
await button("Resume").waitFor()
const rested = { count: await counted(), sentence: await sentence() }
await toggle("Tables").click()
await page.waitForTimeout(400)
check(await button("Resume").isVisible(), "a paused reading stays paused")
await button("Resume").click()
await button("Pause").waitFor()
await reads(page, rested.sentence.slice(0, 20))
await page.waitForFunction(
  (count) =>
    !document
      .querySelector("reader-extension")
      .shadowRoot.querySelector("output")
      .textContent.includes(`of ${count}`),
  rested.count
)
check(true, "and goes on from its sentence, without what was switched off")
await toggle("Tables").click()

// The lists in them open over the page and leave it as it is.
await panel.getByRole("combobox", { name: "Run the voices on" }).click()
const list = bar(page).getByRole("listbox")
await list.waitFor()
check(
  await page.evaluate(
    () =>
      document.body.getAttribute("style") === null &&
      document.documentElement.getAttribute("style") === null
  ),
  "a list opens in them and leaves the page's styles alone"
)
await shot(page, "panel-list")
const under = await sentence()
await page.keyboard.press("ArrowDown")
await page.keyboard.press("ArrowRight")
await page.waitForTimeout(200)
check(
  (await list.isVisible()) && (await sentence()) === under,
  "whose keys are its own"
)
await page.keyboard.press("Escape")
await list.waitFor({ state: "hidden" })
check(await panel.isVisible(), "Escape closes the list alone")

// The voices take their place.
const before = await sentence()
await panel.getByRole("button", { name: /Eleanor/ }).click()
await panel.getByRole("heading", { name: "Voices" }).waitFor()
await page.waitForTimeout(300)
await shot(page, "panel-voices")
await panel.getByRole("button", { name: "Listen" }).click()
await panel.getByRole("button", { name: "Stop" }).waitFor()
check(
  await button("Stop").first().isVisible(),
  "a voice is tried and the bar stays"
)
await panel.getByRole("button", { name: "Listen" }).waitFor()
await button("Continue").waitFor()
await panel
  .getByRole("button", { name: /^Martha/ })
  .first()
  .click()
await panel.getByRole("button", { name: "Back to the settings" }).click()
const chosen = await panel
  .getByRole("button", { name: /Kitten TTS/ })
  .first()
  .innerText()
check(!chosen.includes("Eleanor"), `a voice is chosen (${chosen})`)
await button("Continue").click()
await reads(page, before.slice(0, 20)).then(
  () => check(true, "and the reading goes on from its sentence"),
  () => check(false, "and the reading goes on from its sentence")
)

// Escape closes the settings first, then the reading.
await page.keyboard.press("Escape")
await panel.waitFor({ state: "detached" })
check(await isPlaying(), "Escape closes them and the reading goes on")
await page.keyboard.press("s")
await panel.waitFor()
check(true, "S opens them")
// A press on the page puts them away, and reads nothing.
const read = await sentence()
await page.getByText("On the third night the wind turned.").click()
await panel.waitFor({ state: "detached" })
check(
  !(await sentence()).startsWith("On the third night") && read !== null,
  "a press on the page closes them and reads nothing from there"
)
await page.keyboard.press("Tab")
await page.keyboard.press("s")
await panel.waitFor()
await page.waitForTimeout(350)
same(
  await page.evaluate(
    () =>
      document
        .querySelector("reader-extension")
        .shadowRoot.activeElement?.getAttribute("aria-label") ?? null
  ),
  "Settings",
  "whoever goes by the keyboard is taken into them"
)
await page.keyboard.press("s")
await panel.waitFor({ state: "detached" })
await button("Stop").click()
await frame(page).waitFor({ state: "detached" })
check(true, "Stop takes everything away")

// The same settings, in the page Chrome links to.
const options = await context.newPage()
await options.goto(`chrome-extension://${id}/options.html`)
const voice = await options
  .getByRole("button", { name: /Kitten TTS/ })
  .first()
  .innerText()
same(voice, chosen, "what was chosen on the page is kept in the extension")
await options.close()

// On a dark page, and in a narrow window.
const night = await open("night")
await press(night)
await bar(night).getByRole("button", { name: "Pause" }).waitFor()
await night.keyboard.press("s")
await night.waitForTimeout(500)
await shot(night, "panel-night")
await night.setViewportSize({ width: 390, height: 700 })
await night.waitForTimeout(400)
await shot(night, "panel-narrow")
const narrow = await bar(night)
  .getByRole("region", { name: "Settings" })
  .boundingBox()
check(
  narrow.x >= 0 && narrow.x + narrow.width <= 390 && narrow.y >= 0,
  `they fit a narrow window (${Math.round(narrow.width)} × ${Math.round(narrow.height)})`
)
const gear = await bar(night)
  .getByRole("button", { name: "Settings", exact: false })
  .boundingBox()
const paused = await bar(night)
  .getByRole("button", { name: "Pause" })
  .boundingBox()
check(
  Math.abs(gear.y + gear.height / 2 - paused.y - paused.height / 2) < 4,
  "and the bar's buttons stay on one line there"
)
await night.close()

await finish()
