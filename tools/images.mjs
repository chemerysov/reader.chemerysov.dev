// Renders the pictures that come from others: in public/, favicon.ico (32 px)
// and apple-touch-icon.png (180 px, square, since iOS rounds it) from
// favicon.svg, with the browser extension's icons in extension/icons/, and
// og-image.png, the picture links show, from the top of the
// built landing page at 1200 × 630. Run after `pnpm build`, then build again
// so they are in dist/; run it again when the icon or the page's look changes.
import { mkdir, readFile, writeFile } from "node:fs/promises"

import { chromium } from "playwright"

import { muted } from "../test/silence.mjs"
import { serve } from "./serve.mjs"

const svg = await readFile("public/favicon.svg", "utf8")
const browser = await chromium.launch(muted.chromium)

async function render(markup, size, options = {}) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  })
  await page.setContent(
    `<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`
  )
  const png = await page.screenshot({ ...options })
  await page.close()
  return png
}

// An .ico file holding one PNG.
const png32 = await render(svg, 32, { omitBackground: true })
const header = Buffer.alloc(22)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(1, 4)
header.writeUInt8(32, 6)
header.writeUInt8(32, 7)
header.writeUInt16LE(1, 10)
header.writeUInt16LE(32, 12)
header.writeUInt32LE(png32.length, 14)
header.writeUInt32LE(22, 18)
await writeFile("public/favicon.ico", Buffer.concat([header, png32]))

await writeFile(
  "public/apple-touch-icon.png",
  await render(svg.replace(' rx="6"', ""), 180)
)

// The browser extension's icons, at the sizes Chrome asks for. The Web Store
// shows the largest, and wants 16 px of nothing around it.
await mkdir("extension/icons", { recursive: true })
for (const size of [16, 32, 48, 128]) {
  const margin = size === 128 ? 16 : 0
  await writeFile(
    `extension/icons/${size}.png`,
    await render(
      `<style>svg{box-sizing:border-box;padding:${margin}px}</style>${svg}`,
      size,
      { omitBackground: true }
    )
  )
}

const site = await serve()
const page = await browser.newPage({
  viewport: { width: 1200, height: 630 },
  deviceScaleFactor: 1,
  reducedMotion: "reduce",
})
// The top of the landing page: its headline, and the picture of a reading.
await page.goto(site.url, { waitUntil: "load" })
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(300)
await page.screenshot({ path: "public/og-image.png" })
site.close()

await browser.close()
console.log(
  "public/favicon.ico, public/apple-touch-icon.png, public/og-image.png, extension/icons/"
)
