// A first visit on a poor connection, from the build (pnpm build first):
// every page with its scripts blocked, with each stylesheet and script failing
// once, and with its scripts six seconds late. The pages outside the app must
// be readable in every case; the app must say what it needs without scripts,
// and come up once a failed file is asked for again.
//   node test/first.mjs          ENGINE=webkit or firefox for those
import { chromium, firefox, webkit } from "playwright"

import { serve } from "../tools/serve.mjs"

const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const engine = process.env.ENGINE ?? "chromium"
const browser = await { chromium, firefox, webkit }[engine].launch()

function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}
const check = (ok, message) =>
  ok ? console.log(`ok  ${message}`) : fail(message)

const PAGES = [
  ["/", "Reads your text aloud, on your own device."],
  ["/voices/", "Choosing a voice"],
  ["/legal/", "Privacy and terms"],
]
// Whether the stylesheet has reached the page: its body is no longer in the
// browser's own serif.
const styled = (page) =>
  page.evaluate(
    () => !getComputedStyle(document.body).fontFamily.includes("Times")
  )

// Scripts blocked.
{
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  for (const [path, heading] of PAGES) {
    await page.goto(base + path, { waitUntil: "load" })
    check(
      (await page.getByRole("heading", { name: heading }).isVisible()) &&
        (await styled(page)),
      `${path} is readable and styled with scripts blocked`
    )
  }
  await page.goto(`${base}/app/`, { waitUntil: "load" })
  // A browser driven with its scripts switched off still reads the page as
  // one that has them, and so keeps the note folded; it is looked for in the
  // page's source.
  check(
    (await page.locator("noscript").innerHTML()).includes(
      "which needs JavaScript"
    ),
    "the app says that it needs scripts"
  )
  await context.close()
}

// Each stylesheet and script failing once.
{
  const context = await browser.newContext()
  const failed = new Set()
  await context.route(/\.(css|js)(\?|$)/, (route) => {
    const { pathname } = new URL(route.request().url())
    // The script that asks again has to arrive itself.
    if (failed.has(pathname) || pathname === "/recover.js") {
      return route.continue()
    }
    failed.add(pathname)
    return route.abort()
  })
  const page = await context.newPage()
  for (const [path, heading] of PAGES) {
    failed.clear()
    await page.goto(base + path, { waitUntil: "domcontentloaded" })
    await page
      .waitForFunction(
        () => !getComputedStyle(document.body).fontFamily.includes("Times"),
        null,
        { timeout: 15_000 }
      )
      .catch(() => undefined)
    check(
      (await styled(page)) &&
        (await page.getByRole("heading", { name: heading }).isVisible()),
      `${path} recovers its stylesheet when it fails once`
    )
  }
  failed.clear()
  await page.goto(`${base}/app/`, { waitUntil: "domcontentloaded" })
  const field = page.getByLabel("Text to read aloud")
  await field.waitFor({ timeout: 20_000 }).catch(() => undefined)
  check(
    (await field.isVisible()) && (await styled(page)),
    "the app comes up when its script and stylesheet fail once"
  )
  await context.close()
}

// Scripts six seconds late.
{
  const context = await browser.newContext()
  // The app's own scripts. The two in every page's head, which ask again for
  // a failed file and set the theme, are a few hundred bytes each and hold
  // the page as its own HTML would.
  await context.route(/\/assets\/.*\.js(\?|$)/, async (route) => {
    await new Promise((done) => setTimeout(done, 6000))
    await route.continue()
  })
  const page = await context.newPage()
  for (const [path, heading] of PAGES) {
    const began = Date.now()
    await page.goto(base + path, { waitUntil: "commit" })
    await page.getByRole("heading", { name: heading }).waitFor()
    check(
      Date.now() - began < 5000 && (await styled(page)),
      `${path} is readable before its late scripts arrive`
    )
  }
  await page.goto(`${base}/app/`, { waitUntil: "commit" })
  await page.getByLabel("Text to read aloud").waitFor({ timeout: 30_000 })
  check(true, "the app comes up when its scripts are late")
  await context.close()
}

await browser.close()
own?.close()
