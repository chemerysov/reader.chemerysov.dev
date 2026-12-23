// Screenshots of the build (pnpm build first) at phone, tablet and computer
// sizes in Chromium, WebKit and Firefox: every page outside the app, and the
// app empty, with text, with each of its menus and panels open, its library
// and its settings. Reports sideways overflow and console errors, policy refusals
// included. ENGINES picks the browsers; THEME=dark shoots the dark theme.
//   node test/shoot.mjs
import { mkdir } from "node:fs/promises"

import { chromium, firefox, webkit } from "playwright"

import { serve } from "../tools/serve.mjs"
import { muted, muteWebAudio } from "./silence.mjs"

// The build on a port of its own; BASE names another address instead.
const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url

const sizes = [
  ["phone", 390, 844],
  ["tablet", 820, 1180],
  ["computer", 1440, 900],
]
const engines = (process.env.ENGINES ?? "chromium,webkit,firefox").split(",")
const types = { chromium, webkit, firefox }
const theme = process.env.THEME ?? "light"
const text =
  "Reader reads text aloud in the browser. Paste an article, a chapter or a note, press the button, and listen while you do something else."
await mkdir("test/shots", { recursive: true })

for (const name of engines) {
  const browser = await types[name].launch(muted[name])
  for (const [size, width, height] of sizes) {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: size === "computer" ? 1 : 2,
      reducedMotion: "reduce",
      colorScheme: theme,
    })
    await context.addInitScript(muteWebAudio)
    const page = await context.newPage()
    const errors = []
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
    page.on("pageerror", (e) => errors.push(String(e)))
    const logged = []
    const overflow = []
    // WebKit's screenshots add a style of their own, which the policy refuses,
    // so what a screenshot causes is dropped.
    const shot = async (state, whole = false) => {
      logged.push(...errors.splice(0))
      overflow.push(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth
        )
      )
      // After the last change is drawn and every animation has ended.
      await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise((done) => requestAnimationFrame(() => done()))
        // One that is cut short ends too.
        await Promise.allSettled(
          document.getAnimations().map((a) => a.finished)
        )
      })
      await page.screenshot({
        path: `test/shots/${state}-${size}-${name}${theme === "dark" ? "-dark" : ""}.png`,
        fullPage: whole,
      })
      await page.waitForTimeout(100)
      errors.length = 0
    }

    for (const [state, path] of [
      ["landing", "/"],
      ["voices", "/voices/"],
      ["legal", "/legal/"],
      ["missing", "/nothing-here"],
    ]) {
      await page.goto(base + path, { waitUntil: "load" })
      if (state === "missing") {
        // The browser's own word that the address is not there.
        errors.length = 0
      }
      await shot(state, true)
    }

    await page.goto(`${base}/app/`, { waitUntil: "load" })
    // The status settles once the worker has looked for the voice.
    await page.getByRole("button", { name: /^Voices: / }).waitFor()
    await shot("empty")
    await page.getByLabel("Text to read aloud").fill(text)
    await shot("text")
    await page.getByRole("button", { name: /^Speed/ }).click()
    await page.getByRole("menu").waitFor()
    await shot("speed")
    await page.keyboard.press("Escape")
    await page.getByRole("menu").waitFor({ state: "hidden" })
    await page.getByRole("button", { name: /^Voices: / }).click()
    await page.getByRole("dialog").waitFor()
    await shot("picker")
    await page.keyboard.press("Escape")
    await page.getByRole("dialog").waitFor({ state: "hidden" })
    await page.getByRole("button", { name: "Appearance" }).click()
    await page.getByRole("dialog").waitFor()
    await shot("appearance")
    await page.keyboard.press("Escape")
    await page.getByRole("dialog").waitFor({ state: "hidden" })
    // The text is kept a moment after it was typed.
    await page.waitForTimeout(900)
    await page.getByRole("link", { name: "Reader" }).click()
    await page.getByRole("heading", { name: "Library" }).waitFor()
    await page
      .getByRole("list", { name: "Texts" })
      .getByRole("button")
      .first()
      .waitFor()
    await shot("library")
    await page.getByRole("button", { name: "Settings" }).click()
    await page.getByRole("heading", { name: "Settings" }).waitFor()
    await shot("settings")
    console.log(
      `${size} ${name}: overflow ${overflow.join("/")}px${logged.length ? `, errors: ${logged.join(" | ")}` : ""}`
    )
    await context.close()
  }
  await browser.close()
}
own?.close()
