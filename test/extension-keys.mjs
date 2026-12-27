// The keys of a reading on a page that plays music, in Chromium with the
// extension loaded (pnpm build:extension first): Space pauses the reading,
// not the music, whichever part of the music's player was pressed last, and
// is left to what the Tab key was used to reach and to a field.
//   node test/extension-keys.mjs
import {
  bar,
  check,
  context,
  finish,
  open,
  press,
  same,
} from "./extension-context.mjs"

// As another site sends them, without Reader's headers, which allow no frame.
await context.route(/\/(music|player|comments)\.html$/, async (route) => {
  const response = await route.fetch()
  await route.fulfill({
    contentType: "text/html; charset=utf-8",
    body: await response.text(),
  })
})
const page = await open("music")
const played = async () => {
  const counts = await Promise.all(
    page.frames().map((each) => each.evaluate(() => window.presses))
  )
  return counts.reduce((sum, count) => sum + count, 0)
}
const button = (name) => bar(page).getByRole("button", { name })
const isPlaying = () => button("Pause").isVisible()
const embedded = (id) => page.frameLocator(id).locator("#play")

/** Space pauses the reading and resumes it, and the music hears nothing. */
async function takesSpace(what) {
  const before = await played()
  await page.keyboard.press("Space")
  const paused = await button("Resume")
    .waitFor({ timeout: 2000 })
    .then(
      () => true,
      () => false
    )
  check(paused, `Space pauses the reading ${what}`)
  if (paused) {
    await page.keyboard.press("Space")
    await button("Pause").waitFor()
  }
  same((await played()) - before, 0, "  and not the music")
}

// Music started in an embedded player, and then the reading.
await embedded("#embed").click()
await press(page)
await button("Pause").waitFor()
await takesSpace("begun after an embedded player was pressed")

for (const [selector, what] of [
  ["#play", "after the music's button was pressed"],
  ["#drawn", "after a button that is not a real one was pressed"],
  ["#volume", "after the volume was set"],
]) {
  await page.locator(selector).click()
  await takesSpace(what)
}
const pressed = await played()
await embedded("#embed").click()
await page.waitForTimeout(200)
same((await played()) - pressed, 1, "an embedded player is still pressed")
await takesSpace("after it")

// What is left alone.
const reading = await isPlaying()
await page.locator("#note").click()
await page.keyboard.type("a b")
same(await page.locator("#note").inputValue(), "a b", "a field is typed in")
await embedded("#form").click()
await page.waitForTimeout(200)
const inside = await played()
await page.keyboard.press("Space")
await page.waitForTimeout(200)
check((await played()) > inside, "another frame keeps its keys")
await page.locator("h1").click()
await page.locator("#note").focus()
await page.keyboard.press("Shift+Tab")
await page.keyboard.press("Shift+Tab")
await page.keyboard.press("Shift+Tab")
const tabbed = await played()
await page.keyboard.press("Space")
await page.waitForTimeout(200)
check(
  (await played()) > tabbed && (await isPlaying()) === reading,
  "a button reached with Tab is pressed by Space"
)

await finish()
