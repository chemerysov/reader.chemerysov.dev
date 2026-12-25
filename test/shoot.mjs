// Screenshots of the build (pnpm build first) at phone, tablet and computer
// sizes in Chromium, WebKit and Firefox: every page outside the app, and the
// app empty, with text, with each of its menus and panels open, its library
// and its settings, and a PDF with the menu of its pages. Reports sideways overflow and console errors, policy refusals
// included. ENGINES picks the browsers; THEME=dark shoots the dark theme.
//   node test/shoot.mjs
import { mkdir } from "node:fs/promises"
import { join } from "node:path"

import { chromium, firefox, webkit } from "playwright"

import { serve } from "../tools/serve.mjs"
import { fixtures } from "./fixtures.mjs"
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
const paper = join(await fixtures(), "paper.pdf")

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
    // The pages of the PDF are told apart by geometry, which needs no model.
    await context.addInitScript(() => {
      if (localStorage.getItem("reader-settings") === null) {
        localStorage.setItem(
          "reader-settings",
          JSON.stringify({ pageLayout: "geometry" })
        )
      }
    })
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

    // The app as a visitor first finds it: the library, with nothing in it.
    await page.goto(`${base}/app/`, { waitUntil: "load" })
    await page.getByRole("heading", { name: "Library" }).waitFor()
    // The status settles once the worker has looked for the voice.
    await page.getByRole("button", { name: /^Voices: / }).waitFor()
    await shot("home")
    await page.goto(`${base}/app/new`, { waitUntil: "load" })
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
      .getByRole("link")
      .first()
      .waitFor()
    await shot("library")
    await page.getByRole("button", { name: "New folder" }).click()
    await page.getByLabel("Name of the folder").fill("Articles")
    await page.keyboard.press("Enter")
    await page.getByRole("dialog").waitFor({ state: "hidden" })
    await page.keyboard.press("x")
    await page.getByRole("checkbox").first().click()
    await shot("selecting")
    await page.keyboard.press("m")
    await page.getByRole("dialog").waitFor()
    await shot("move")
    await page.keyboard.press("Escape")
    await page.getByRole("dialog").waitFor({ state: "hidden" })
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Settings" }).click()
    await page.getByRole("heading", { name: "Settings" }).waitFor()
    await shot("settings")
    // A PDF, drawn as its pages, and the menu of its pages.
    await page.getByRole("link", { name: "Reader", exact: true }).click()
    await page.locator('input[type="file"]').setInputFiles(paper)
    await page.locator('[data-page="0"] canvas').waitFor()
    await page.waitForFunction(
      () => document.querySelectorAll(".pdf-words span[data-at]").length > 40
    )
    await shot("pdf")
    await page.getByRole("button", { name: /^Page 1 of/ }).click()
    await page.getByRole("dialog").waitFor()
    await shot("pages")
    console.log(
      `${size} ${name}: overflow ${overflow.join("/")}px${logged.length ? `, errors: ${logged.join(" | ")}` : ""}`
    )
    await context.close()
  }
  await browser.close()
}
own?.close()
