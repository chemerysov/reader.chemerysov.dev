// The links of a PDF, from the build (pnpm build first): one to a place of the
// document goes there and Back returns, by the browser, the button and its
// key; one to another site is left to a new tab; none of them reads a
// sentence, moves the page under a reading or keeps its words from being
// selected. Nothing it plays is heard.
//   node test/links.mjs        ENGINE=webkit or firefox for those
import { join } from "node:path"

import { serve } from "../tools/serve.mjs"
import { fixtures } from "./fixtures.mjs"
import { open } from "./voices.mjs"

const files = await fixtures()
const own = await serve()
const { context, page, errors } = await open({
  settings: {
    pageLayout: "geometry",
    voice: { model: "kitten-nano", voice: "eleanor" },
  },
})
await context.route("https://example.com/**", (route) =>
  route.fulfill({ contentType: "text/html", body: "<title>Elsewhere</title>" })
)

const check = (ok, message) => {
  console.log(`${ok ? "ok " : "FAIL"} ${message}`)
  if (!ok) {
    process.exitCode = 1
  }
}
const button = (name) => page.getByRole("button", { name })
const link = (words) =>
  page.locator(".pdf-words > a[tabindex='-1'], .pdf-words > a").filter({
    hasText: new RegExp(`^${words}$`),
  })
/** How far below the top of the view a page starts, in its own heights. */
const topOf = (index) =>
  page.evaluate((at) => {
    const box = document
      .querySelector(`[data-page="${at}"]`)
      .getBoundingClientRect()
    const view = document
      .querySelector("[aria-label=Document]")
      .getBoundingClientRect()
    return (box.top - view.top) / box.height
  }, index)
const isAt = (index, share = 0) =>
  page.waitForFunction(
    ([at, down]) => {
      const box = document
        .querySelector(`[data-page="${at}"]`)
        .getBoundingClientRect()
      const view = document
        .querySelector("[aria-label=Document]")
        .getBoundingClientRect()
      return Math.abs((box.top - view.top) / box.height + down) < 0.04
    },
    [index, share]
  )
const quiet = async () =>
  (await button("Pause").count()) === 0 &&
  (await button("Resume").count()) === 0

await page.goto(`${own.url}/app/`, { waitUntil: "load" })
await page.getByRole("heading", { name: "Library" }).waitFor()
await page.locator('input[type="file"]').setInputFiles(join(files, "links.pdf"))
await link("later").waitFor()
await page.waitForFunction(() => /\/text\/\d+$/.test(location.pathname))
const address = page.url()

// To a page, and back by the browser.
await page.mouse.move(600, 400)
await page.mouse.wheel(0, 40)
await page.waitForTimeout(200)
const before = await topOf(0)
await link("later").click()
await isAt(6)
check(page.url() === `${address}#page=7`, "a link goes to its page")
check(await quiet(), "and reads nothing")
await page.goBack()
await isAt(0, -before)
check(page.url() === address, "the browser's Back returns to where it was")
await page.goForward()
await isAt(6)
check(true, "and Forward goes there again")

// Through two links, and back by the button and its key.
await link("after").click()
await isAt(9)
await button("Back to page 7").click()
await isAt(6)
await button("Back to page 1").waitFor()
check(true, "a button leads back, a step at a time")
await page.keyboard.press("b")
await isAt(0, -before)
await button(/^Back to page/).waitFor({ state: "detached" })
check(true, "as its key does, and it goes once there is no step left")

// Down a page, the box of a picture, and the Tab key.
await link("down").click()
await page.waitForFunction(
  () => document.querySelector("[aria-label=Document]").scrollTop > 0
)
await page.waitForTimeout(200)
const deep = await page
  .locator('[data-page="8"] .pdf-words > *', { hasText: /^named\.$/ })
  .boundingBox()
check(
  deep !== null && deep.y > 0 && deep.y < 400,
  `a link down a page brings its place into sight (${Math.round(deep?.y ?? -1)})`
)
await page.keyboard.press("b")
await isAt(0, -before)
await page.getByRole("link", { name: "Page 3" }).last().click()
await isAt(2)
check(true, "a picture that is a link is one here too")
await page.goBack()
await isAt(0, -before)
// Once the page is drawn again.
await link("later").waitFor()
if (process.env.ENGINE !== "webkit") {
  await page.keyboard.press("Tab")
  check(
    await page.evaluate(() => document.activeElement.matches(".pdf-words > a")),
    "the Tab key comes to a link"
  )
}
const stops = await page
  .locator('[data-page="0"] .pdf-words > a:not([tabindex="-1"])')
  .count()
// Chromium writes the picture's link twice, as its line and as itself.
check(stops === 5, `and stops once at each (${stops})`)

// Another site, and a place opened in a tab of its own.
const [other] = await Promise.all([
  context.waitForEvent("page"),
  link("another").click(),
])
await other.waitForLoadState()
check(
  other.url() === "https://example.com/more" && page.url() === address,
  "a link to another site opens in a new tab"
)
await other.close()
const tab = await context.newPage()
await tab.goto(`${address}#page=7`)
await tab.waitForFunction(
  () =>
    document.querySelector('[data-page="6"]')?.getBoundingClientRect().top < 200
)
check(true, "an address with a page in it opens there")
await tab.close()

// Selecting from the words of a link.
// Safari starts no selection on a link, on any page.
const start =
  process.env.ENGINE === "webkit"
    ? page.locator(".pdf-words > span", { hasText: /^on$/ }).first()
    : link("later")
const from = await start.boundingBox()
const to = await link("this").boundingBox()
await page.mouse.move(from.x + 1, from.y + from.height / 2)
await page.mouse.down()
await page.mouse.move(to.x, to.y + to.height / 2, { steps: 5 })
await page.mouse.move(to.x + to.width - 1, to.y + to.height / 2, { steps: 5 })
await page.mouse.up()
await page.waitForTimeout(200)
const chosen = await page.evaluate(() => getSelection().toString())
check(
  chosen.replace(/\s+/g, " ").includes("later page of thi") &&
    page.url() === address,
  `the words of a link are selected by dragging (${chosen.replace(/\s+/g, " ")})`
)
await page.mouse.click(1100, 420)

// While the page is read: the reading goes on, and the view stays away.
await page
  .locator('[data-page="0"] .pdf-words > span', { hasText: /^Sentences$/ })
  .first()
  .click()
await button("Pause").waitFor()
await page.waitForFunction(() => CSS.highlights?.get("reader-word")?.size > 0)
await link("later").click()
await isAt(6)
await page.waitForTimeout(4000)
await isAt(6)
check(
  (await button("Pause").count()) === 1,
  "a reading goes on while a link is followed, and does not pull the page back"
)
await button("Follow reading").click()
await page.waitForFunction(
  () =>
    document.querySelector('[data-page="0"]').getBoundingClientRect().bottom > 0
)
check(true, "until it is followed again")

check(errors.length === 0, "no errors")
for (const error of errors) {
  console.log(`     ${error}`)
}
await context.close()
own.close()
