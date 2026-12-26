// The browser extension on pages left and come back to with Back and Forward,
// which Chrome keeps as they were: the reading ends as its page is left, the
// page can be read again, by the settings of the moment, and Chrome records no
// error of the extension.
//   pnpm build:extension && node test/extension-back.mjs
import {
  check,
  context,
  finish,
  frame,
  id,
  open,
  press,
  reads,
  same,
  site,
  worker,
} from "./extension-context.mjs"

const heard = () =>
  worker.evaluate(async () => {
    const [player] = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
    })
    return player !== undefined
  })

/** Goes to another page and back, and says whether the page was kept. */
async function away(page) {
  await page.evaluate(() => {
    window.kept = false
    addEventListener("pageshow", ({ persisted }) => (window.kept = persisted), {
      once: true,
    })
  })
  await page.goto(`${site.url}/night.html`)
  await page.waitForTimeout(400)
  await page.goBack({ waitUntil: "commit" })
  await page.waitForFunction(() => document.readyState === "complete")
  await page.waitForTimeout(300)
  return page.evaluate(() => window.kept === true)
}

const page = await open("article")
await press(page)
await reads(page, "The lighthouse keeper")
check(await away(page), "the page left is kept for the Back button")
same(await frame(page).count(), 0, "it is no longer read on coming back")
check(await heard(), "the player's page is still open")
await press(page)
await reads(page, "The lighthouse keeper")
check(true, "a page come back to is read again")

// Left again with the reading paused, and with nothing read.
await page.keyboard.press("Space")
await away(page)
await press(page)
await reads(page, "The lighthouse keeper")
check(true, "also after it was left with its reading paused")
await page.keyboard.press("Escape")
await frame(page).waitFor({ state: "detached" })
await away(page)

// A setting changed while the page was away. The player hears of it at about
// the time it is asked to read, which must not end the reading.
const options = `chrome-extension://${id}/options.html`
const change = async () => {
  const settings = await context.newPage()
  await settings.goto(options)
  await settings.getByRole("switch", { name: "Highlight the word" }).click()
  await settings.close()
}
await change()
await press(page)
await reads(page, "The lighthouse keeper")
await page.waitForTimeout(700)
same(
  await page.evaluate(() => CSS.highlights.get("reader-word")?.size ?? 0),
  0,
  "and by the settings changed in the meantime"
)
let ended = 0
for (let i = 0; i < 9; i++) {
  await page.keyboard.press("Escape")
  await frame(page).waitFor({ state: "detached" })
  await change()
  await press(page)
  await page.waitForTimeout(600)
  ended += (await frame(page).count()) === 0 ? 1 : 0
}
same(ended, 0, "a reading begun just after a change goes on")

// Another voice chosen while the page is read.
await page.keyboard.press("ArrowRight")
await page.keyboard.press("ArrowRight")
await reads(page, "The keeper climbed the stairs")
const settings = await context.newPage()
await settings.goto(options)
await settings.getByRole("button", { name: /Eleanor/ }).click()
const voices = settings.getByRole("dialog")
await voices.getByRole("button", { name: /^Otis/ }).first().click()
await page.bringToFront()
await page.waitForTimeout(1500)
same(await frame(page).count(), 1, "a voice chosen meanwhile goes on reading")
same(
  await page.evaluate(() =>
    [...CSS.highlights.get("reader-sentence")][0]
      .toString()
      .startsWith("The keeper climbed the stairs")
  ),
  true,
  "from the sentence it is at"
)
await settings.close()

// The button pressed, and the page left before its reading has begun.
await press(page)
await frame(page).waitFor({ state: "detached" })
await press(page)
await away(page)
same(await frame(page).count(), 0, "a reading not begun does not begin later")
await press(page)
await reads(page, "The lighthouse keeper")
check(true, "and the page can be read after it")

await finish()
