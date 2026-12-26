// The browser extension's build in Chromium, with what its checks share: the
// check server, a page read, the extension's button pressed as a person
// presses it, and what is lit up. Nothing it plays is heard.
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"

import { chromium } from "playwright"

import { serve } from "../tools/serve.mjs"
import { muted } from "./silence.mjs"

export function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}
export const check = (ok, message) =>
  ok ? console.log(`ok  ${message}`) : fail(message)
export const same = (got, wanted, message) => {
  check(got === wanted, message)
  if (got !== wanted) {
    console.log(`     got    ${JSON.stringify(got)}`)
    console.log(`     wanted ${JSON.stringify(wanted)}`)
  }
}

export const site = await serve("test/fixtures/extension")
const errors = []
export const watch = (page, name) => {
  page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`))
  page.on("console", (message) => {
    // A page without an icon of its own asks for one in vain.
    if (message.type() === "error" && !message.text().includes("404")) {
      errors.push(`${name}: ${message.text()}`)
    }
  })
}

// The copy loaded asks this check's own server for the models, as the site's
// checks do, so that none is downloaded twice. Two checks may run at once.

const copy = resolve(`node_modules/.cache/reader-extension/${process.pid}`)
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

export const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  viewport: { width: 1200, height: 800 },
  // Chrome keeps a page left for the Back button, which Playwright turns off.
  ignoreDefaultArgs: ["--disable-back-forward-cache"],
  args: [
    ...muted.chromium.args,
    `--disable-extensions-except=${copy}`,
    `--load-extension=${copy}`,
    // Lets the toolbar button be pressed as a person presses it.
    "--enable-unsafe-extension-debugging",
  ],
})
context.setDefaultTimeout(20_000)
export const worker =
  context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"))
export const id = worker.url().split("/")[2]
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
export async function press(page) {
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

export async function open(name) {
  const page = await context.newPage()
  watch(page, name)
  await page.goto(`${site.url}/${name}.html`)
  return page
}

export const frame = (page) => page.locator("reader-extension")
// The bar and what floats over it, which has no box of its own.
export const bar = (page) => frame(page)
export const lit = (page) =>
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
export const reads = (page, sentence) =>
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
export const seen = (page) =>
  page.evaluate(() => {
    const range = CSS.highlights.get("reader-word")?.values().next().value
    const box = range?.getBoundingClientRect()
    return box !== undefined && box.top >= 0 && box.bottom <= innerHeight - 80
  })
export const left = (page) =>
  page.evaluate(() => ({
    frame: document.querySelector("reader-extension") !== null,
    sheets: document.adoptedStyleSheets.length,
    highlights: CSS.highlights.size,
    fonts: document.fonts.size,
  }))
export const shot = async (page, name) => {
  if (process.env.SHOTS) {
    await mkdir("test/shots", { recursive: true })
    await page.screenshot({ path: `test/shots/extension-${name}.png` })
  }
}

// The list of errors that Chrome keeps of an extension and shows of it.
const manager = await context.newPage()
await manager.goto("chrome://extensions")
await manager.evaluate(async (extensionId) => {
  await chrome.developerPrivate.updateProfileConfiguration({
    inDeveloperMode: true,
  })
  await chrome.developerPrivate.updateExtensionConfiguration({
    extensionId,
    errorCollection: true,
  })
}, id)
export const recorded = () =>
  manager.evaluate(async (extension) => {
    const { runtimeErrors, manifestErrors } =
      await chrome.developerPrivate.getExtensionInfo(extension)
    return [...manifestErrors, ...runtimeErrors].map(
      ({ message, source }) => `${source}: ${message}`
    )
  }, id)

/** Says what went wrong in the pages, and closes the browser. */
export async function finish() {
  errors.push(...(await recorded()))
  check(errors.length === 0, "no errors in the pages or the extension")
  for (const error of errors) {
    console.log(`     ${error}`)
  }

  await context.close()
  site.close()
  await rm(copy, { recursive: true, force: true })
}
