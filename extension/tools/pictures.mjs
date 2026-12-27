// Makes the pictures the Chrome Web Store shows of the extension, in
// extension/store/: five of it reading a page (test/fixtures/extension/
// walden.html), 1280 × 800, and the two tiles with its name. They are taken of
// the build, so `pnpm build:extension` comes first.
//   node extension/tools/pictures.mjs
import { mkdir, readFile, writeFile } from "node:fs/promises"

import {
  bar,
  context,
  finish,
  id,
  open,
  press,
  reads,
} from "../../test/extension-context.mjs"

const STORE = "extension/store"
await mkdir(STORE, { recursive: true })

// What is set by a person who has only just added it, but for the voice's
// name: the usual voice of a computer.
const options = await context.newPage()
await options.goto(`chrome-extension://${id}/options.html`)
await options.evaluate(() => localStorage.removeItem("reader-settings"))
await options.close()

/** A page of 960 × 600 drawn a third larger, since the store shrinks it. */
async function walden(address) {
  const page = await open("walden")
  const session = await context.newCDPSession(page)
  await session.send("Emulation.setDeviceMetricsOverride", {
    width: 960,
    height: 600,
    deviceScaleFactor: 4 / 3,
    mobile: false,
  })
  await page.evaluate((hash) => {
    location.hash = hash
  }, address)
  const take = async (name) => {
    const { data } = await session.send("Page.captureScreenshot", {
      format: "png",
    })
    await writeFile(`${STORE}/${name}.png`, Buffer.from(data, "base64"))
    console.log(`${STORE}/${name}.png`)
  }
  return { page, take }
}

/** Waits until a word is lit up, and holds the reading there. */
async function holdAt(page, word) {
  await page.waitForFunction(
    (wanted) =>
      CSS.highlights.get("reader-word")?.values().next().value?.cloneContents()
        .textContent === wanted,
    word,
    { polling: "raf", timeout: 90_000 }
  )
}

const day = await walden("")
await press(day.page)
await reads(day.page, "When I wrote")
await holdAt(day.page, "shore")
await day.take("1-reading")

// From a sentence pressed, with the bar's settings and voices.
await day.page.getByText("It was a pleasant hillside").click()
await reads(day.page, "It was a pleasant")
await holdAt(day.page, "covered")
await day.page.keyboard.press("s")
await bar(day.page)
  .getByText("What is read", { exact: true })
  .evaluate((heading) => {
    const list = heading.closest(".overflow-y-auto")
    list.scrollTop +=
      heading.getBoundingClientRect().top -
      list.getBoundingClientRect().top -
      14
  })
await day.page.waitForTimeout(400)
await day.take("4-settings")
await day.page.keyboard.press("s")
await day.page.waitForTimeout(400)
await day.page.keyboard.press("s")
await bar(day.page).getByRole("button", { name: /Heart/ }).last().click()
await day.page.waitForTimeout(400)
await day.take("3-voices")
await day.page.close()

const table = await walden("cost")
await table.page.getByText("Two casks of lime").scrollIntoViewIfNeeded()
await press(table.page)
await bar(table.page).getByRole("button", { name: "Stop" }).waitFor()
await table.page.getByText("Two casks of lime").click()
await holdAt(table.page, "high")
await table.take("5-table")
await table.page.close()

const night = await walden("night")
await press(night.page)
await reads(night.page, "When I wrote")
await holdAt(night.page, "Concord")
await night.take("2-dark")
await night.page.close()

// The tiles: the icon's bars, the name and what it does.
const icon = await readFile("public/favicon.svg", "utf8")
for (const [name, width, height, size] of [
  ["tile-small", 440, 280, 44],
  ["tile-large", 1400, 560, 104],
]) {
  const page = await context.newPage()
  await page.setViewportSize({ width, height })
  await page.goto(`chrome-extension://${id}/options.html`)
  // The content policy of the extension's pages takes no stylesheet of a
  // script's, but does take what is set on an element.
  await page.evaluate(
    ([markup, unit]) => {
      document.body.innerHTML = `<div>${markup}<span>Reader</span></div>`
      const tile = document.body.firstElementChild
      tile.style.cssText = `position: fixed; inset: 0; display: flex; gap: ${unit * 0.1}px; align-items: center; justify-content: center; font: 600 ${unit}px "Inter Variable"; letter-spacing: -0.03em; color: #fcfcfc; background: #5d63cd`
      const mark = tile.querySelector("svg")
      mark.style.cssText = `width: ${unit * 1.7}px; height: ${unit * 1.7}px; margin-left: ${unit * -0.4}px`
      mark.querySelector("rect").style.fill = "none"
    },
    [icon, size]
  )
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${STORE}/${name}.png` })
  await page.close()
  console.log(`${STORE}/${name}.png`)
}

await finish()
