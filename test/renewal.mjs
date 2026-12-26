// An open tab takes the site's newer version, from the build (pnpm build
// first): in the library, and with the texts and their places kept; never
// while a text is read or written, something is selected or files are being
// picked; and once only when the version stays the same.
//   node test/renewal.mjs        ENGINE=webkit or firefox for those
import { serve } from "../tools/serve.mjs"
import { open } from "./voices.mjs"

const own = await serve()
const { context, page, errors } = await open()
const check = (ok, message) => {
  console.log(`${ok ? "ok " : "FAIL"} ${message}`)
  if (!ok) {
    process.exitCode = 1
  }
}
const button = (name) => page.getByRole("button", { name })

// The clock runs ahead, so that the site is asked at once.
await page.addInitScript(() => {
  const now = Date.now.bind(Date)
  window.ahead = 0
  Date.now = () => now() + window.ahead
})
// Another version is on the site, for the app alone to see.
let other = false
await page.route("**/app/", async (route) => {
  if (!other || route.request().resourceType() !== "fetch") {
    await route.continue()
    return
  }
  const response = await route.fetch()
  await route.fulfill({
    response,
    body: (await response.text()).replace(
      /(\/assets\/index-)[^/"]+\.js/g,
      "$1Newer123.js"
    ),
  })
})
let loads = 0
page.on("load", () => loads++)
/** Comes back to the tab a while later, and says whether it loaded again. */
async function back() {
  const before = loads
  await page.evaluate(() => {
    window.ahead += 120_000
    window.dispatchEvent(new Event("focus"))
  })
  await page.waitForTimeout(900)
  return loads > before
}

const library = () => page.getByRole("heading", { name: "Library" }).waitFor()
const kept = () =>
  page.waitForFunction(() => /\/text\/\d+$/.test(location.pathname))
const write = async (text) => {
  await page.keyboard.press("n")
  await page.getByLabel("Text to read aloud").fill(text)
}
await page.goto(`${own.url}/app/`, { waitUntil: "load" })
await library()
await write("Another text, which is only there to be selected.")
await kept()
await page.locator("body").press("Escape")
await page.keyboard.press("l")
await library()
check(!(await back()), "nothing is loaded while the version is the same")

// In the library, while something is being done there.
other = true
await page.getByRole("button", { name: "Select", exact: true }).click()
const still = !(await back())
// It is tried for a while.
await page.waitForTimeout(3600)
check(still && loads === 1, "the library stays while something is selected")
await page.keyboard.press("Escape")
const chooser = page.waitForEvent("filechooser")
await page.keyboard.press("o")
await chooser
check(!(await back()), "and while files are being picked")

// Written, and read.
await write(
  "The first line of a text that is kept.\nAnd a second one to read, which is longer than the first one is."
)
check(!(await back()), "a text being written stays")
await kept()
await button("Read aloud").first().click()
await button("Pause").waitFor()
await page.waitForFunction(() => CSS.highlights?.get("reader-word")?.size > 0)
check(!(await back()), "a text being read stays")
check((await button("Pause").count()) === 1, "and is read on")

// On the way to the library.
await page.keyboard.press("ArrowRight")
await page.waitForFunction(() =>
  CSS.highlights
    .get("reader-sentence")
    ?.values()
    .next()
    .value?.cloneContents()
    .textContent.startsWith("And a second")
)
const before = loads
await page.keyboard.press("l")
await page.waitForTimeout(1200)
await library()
check(loads === before + 1, "the library takes the newer version")
await page.getByText("The first line of a text").first().click()
await button("Continue").waitFor()
check(true, "with the text and the place its reading came to")

// Left with its last words not kept yet: a tab that has not renewed itself.
await page.evaluate(() => sessionStorage.removeItem("reader-renewed"))
await page.evaluate(() => (window.ahead += 120_000))
await page.keyboard.press("e")
await page.getByLabel("Text to read aloud").pressSequentially("Last words. ")
const written = loads
await page.keyboard.press("Escape")
await page.keyboard.press("l")
await page
  .waitForFunction(() => window.ahead === 0, null, { timeout: 8000 })
  .catch(() => undefined)
await library()
check(loads === written + 1, "it waits for the last words to be kept")
await page.getByText("The first line of a text").first().click()
await page
  .getByLabel("Text", { exact: true })
  .getByText("Last words.")
  .waitFor()
check(true, "and none of them is lost")

// The page it was given is the same as before.
await page.keyboard.press("l")
await library()
check(!(await back()), "and only once where the version stays the same")

check(errors.length === 0, "no errors")
for (const error of errors) {
  console.log(`     ${error}`)
}
await context.close()
own.close()
