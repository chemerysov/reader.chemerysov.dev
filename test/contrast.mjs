// The colours, measured on the build (pnpm build first): every word and sign
// in sight on every page, in every panel and while a text is read, against
// what it stands on. Words need 4.5:1, large ones and signs 3:1 (WCAG 2.2,
// 1.4.3 and 1.4.11); what cannot be used now is left out. THEME=light
// measures the light theme; SHOTS=<folder> also keeps a picture of each.
//   node test/contrast.mjs         ENGINE=webkit or firefox for those
import { mkdir, readFile } from "node:fs/promises"
import { join } from "node:path"

import { serve } from "../tools/serve.mjs"
import { fixtures } from "./fixtures.mjs"
import { open } from "./voices.mjs"

const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const theme = process.env.THEME ?? "dark"
const shots = process.env.SHOTS
if (shots) {
  await mkdir(shots, { recursive: true })
}
const text = await readFile("test/fixtures/colours.md", "utf8")
const pdf = join(await fixtures(), "paper.pdf")

// What falls short, and how much was measured. It runs in the page, so its
// parts cannot move out of it.
// oxlint-disable unicorn/consistent-function-scoping, unicorn/no-useless-spread -- See above; a typed array has no array's methods.
function measure() {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 1
  const pen = canvas.getContext("2d", { willReadFrequently: true })
  // Any colour CSS can write, over what lies under it.
  const over = (under, colour, alpha = 1) => {
    pen.globalAlpha = 1
    pen.fillStyle = `rgb(${under.join(" ")})`
    pen.fillRect(0, 0, 1, 1)
    pen.globalAlpha = alpha
    pen.fillStyle = colour
    pen.fillRect(0, 0, 1, 1)
    return [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)]
  }
  const light = (colour) => {
    const [r, g, b] = colour.map((each) => {
      const share = each / 255
      return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ratio = (one, other) => {
    const [low, high] = [light(one), light(other)].toSorted((a, b) => a - b)
    return (high + 0.05) / (low + 0.05)
  }
  const chainOf = (element) => {
    const chain = []
    for (let each = element; each !== null; each = each.parentElement) {
      chain.unshift(each)
    }
    return chain
  }
  const ground = (element) => {
    let colour = [255, 255, 255]
    for (const each of chainOf(element)) {
      colour = over(colour, getComputedStyle(each).backgroundColor)
    }
    return colour
  }
  const fade = (element) =>
    chainOf(element).reduce(
      (all, each) => all * Number(getComputedStyle(each).opacity),
      1
    )
  const seen = (element) => {
    const box = element.getBoundingClientRect()
    if (
      box.width < 2 ||
      box.height < 2 ||
      box.bottom <= 0 ||
      box.top >= innerHeight ||
      !element.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      })
    ) {
      return false
    }
    const x = Math.min(Math.max(box.left + box.width / 2, 0), innerWidth - 1)
    const y = Math.min(Math.max(box.top + box.height / 2, 0), innerHeight - 1)
    const top = document.elementsFromPoint(x, y)[0]
    // Under a dialog or a menu it is out of the way.
    return (
      top === undefined ||
      top.contains(element) ||
      element.contains(top) ||
      getComputedStyle(element).pointerEvents === "none"
    )
  }
  const unused = (element) =>
    element.closest(":disabled, [data-disabled], [aria-disabled='true']") !==
    null
  const found = []
  let count = 0
  const judge = (element, what, colour, need) => {
    count++
    const under = ground(element)
    const got = ratio(over(under, colour, fade(element)), under)
    if (got < need) {
      found.push(`${got.toFixed(2)} of ${need}  ${what}`)
    }
  }
  for (const element of document.body.querySelectorAll("*")) {
    if (
      unused(element) ||
      element.closest(".pdf-words, .sr-only, [aria-hidden='true']:not(svg)")
    ) {
      continue
    }
    const style = getComputedStyle(element)
    const said = [...element.childNodes]
      .filter((each) => each.nodeType === Node.TEXT_NODE)
      .map((each) => each.textContent.trim())
      .join(" ")
      .trim()
    const drawn = element.localName === "svg"
    if (
      (said === "" && !drawn && !element.matches("input, textarea")) ||
      !seen(element)
    ) {
      continue
    }
    if (element.matches("input, textarea")) {
      if (element.placeholder !== "" && element.value === "") {
        const hint = getComputedStyle(element, "::placeholder")
        judge(element, `the hint "${element.placeholder}"`, hint.color, 4.5)
      }
      continue
    }
    if (drawn) {
      if (
        element.closest("a, button, [role='button']") !== null ||
        element.querySelector("rect") === null
      ) {
        const name =
          element.closest("[aria-label]")?.getAttribute("aria-label") ??
          element.parentElement.textContent.trim().slice(0, 30)
        judge(
          element,
          `a sign (${name || element.getAttribute("class")})`,
          style.color,
          3
        )
      }
      continue
    }
    const size = Number.parseFloat(style.fontSize)
    const large =
      size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
    judge(element, `"${said.slice(0, 40)}"`, style.color, large ? 3 : 4.5)
  }
  return { found: [...new Set(found)], count }
}

let failed = 0
let measured = 0

/** A browser of its own, so that the parts below run side by side. */
async function visit() {
  const { context, page, errors } = await open({
    settings: {
      theme,
      pageLayout: "geometry",
      // The smallest voice.
      voice: { model: "kitten-nano", voice: "eleanor" },
    },
  })
  page.setDefaultTimeout(20_000)
  return {
    page,
    errors,
    button: (name) => page.getByRole("button", { name }),
    shut: async (role = "dialog") => {
      await page.keyboard.press("Escape")
      await page.getByRole(role).first().waitFor({ state: "hidden" })
    },
    look: async (name) => {
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((each) => each.effect?.getTiming().iterations !== Infinity)
            .map((each) => each.finished)
        )
      })
      if (shots) {
        await page.screenshot({ path: join(shots, `${name}-${theme}.png`) })
      }
      const { found, count } = await page.evaluate(measure)
      measured += count
      if (found.length > 0) {
        failed++
        process.exitCode = 1
        console.log(`FAIL ${name}\n  ${found.join("\n  ")}`)
      } else {
        console.log(`ok  ${name} (${count})`)
      }
    },
    leave: async () => {
      if (errors.length > 0) {
        process.exitCode = 1
        console.log(`FAIL errors: ${errors.join(" | ")}`)
      }
      await context.close()
    },
  }
}

async function pages() {
  const { page, look, errors, leave } = await visit()
  for (const [name, path] of [
    ["landing", "/"],
    ["guide", "/voices/"],
    ["legal", "/legal/"],
    ["missing", "/nothing-here"],
  ]) {
    await page.goto(base + path, { waitUntil: "load" })
    const height = await page.evaluate(() => document.body.scrollHeight)
    for (let top = 0, part = 1; top < height; top += 700, part++) {
      await page.evaluate((to) => scrollTo(0, to), top)
      await look(`${name}-${part}`)
    }
  }
  // The browser's own word that the last of them is not there.
  errors.length = 0
  await leave()
}

async function texts() {
  const { page, look, button, shut, leave } = await visit()
  await page.goto(`${base}/app/`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "Library" }).waitFor()
  await page
    .locator('button[data-status]:not([data-status="starting"])')
    .waitFor()
  await look("library-empty")

  await page.goto(`${base}/app/new`, { waitUntil: "load" })
  const field = page.getByLabel("Text to read aloud")
  await field.waitFor()
  await look("text-empty")
  await field.fill(text)
  await look("text-written")
  await page.keyboard.press("Escape")
  const view = page.getByLabel("Text", { exact: true })
  await view.waitFor()
  await look("text")

  // A selection, and what it offers.
  const line = await view.getByText("A quotation set").boundingBox()
  await page.mouse.move(line.x + 40, line.y + 14)
  await page.mouse.down()
  await page.mouse.move(line.x + 300, line.y + 14, { steps: 5 })
  await page.mouse.up()
  await button("Read selection").waitFor()
  await look("text-selected")
  await button(/^Copy/).click()
  await look("text-copied")
  await page.evaluate(() => getSelection().removeAllRanges())

  await button(/^Speed/).click()
  await page.getByRole("menu").waitFor()
  await look("speed")
  await shut("menu")
  await button("Appearance").click()
  await page.getByRole("dialog").waitFor()
  await look("appearance")
  await shut()
  await button(/^Voices: /).click()
  await page.getByRole("dialog").waitFor()
  await look("voices")
  await shut()
  await page.keyboard.press("?")
  await page.getByRole("dialog").waitFor()
  await look("keys")
  await shut()

  // While it is read, with the sentence and the word lit up.
  await button("Read aloud").click()
  await page.getByText(/Sentence 2 of/).waitFor({ timeout: 120_000 })
  await look("reading")
  const lit = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement)
    return Object.fromEntries(
      [
        "background",
        "foreground",
        "muted-foreground",
        "primary",
        "lit-sentence",
        "lit-word",
        "lit-word-foreground",
      ].map((each) => [each, style.getPropertyValue(`--${each}`)])
    )
  })
  const on = await page.evaluate((colours) => {
    const canvas = document.createElement("canvas")
    const pen = canvas.getContext("2d")
    const stack = (...all) => {
      for (const each of all) {
        pen.fillStyle = each
        pen.fillRect(0, 0, 1, 1)
      }
      const rgb = [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)].map(
        (each) => {
          const share = each / 255
          return share <= 0.04045
            ? share / 12.92
            : ((share + 0.055) / 1.055) ** 2.4
        }
      )
      return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
    }
    const ratio = (one, other) =>
      (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05)
    const ground = colours.background
    const sentence = [ground, colours["lit-sentence"]]
    const word = [...sentence, colours["lit-word"]]
    return {
      "text on the sentence": ratio(
        stack(...sentence),
        stack(...sentence, colours.foreground)
      ),
      "a link on the sentence": ratio(
        stack(...sentence),
        stack(...sentence, colours.primary)
      ),
      "muted text on the sentence": ratio(
        stack(...sentence),
        stack(...sentence, colours["muted-foreground"])
      ),
      "text on the word": ratio(
        stack(...word),
        stack(...word, colours["lit-word-foreground"])
      ),
      "the sentence on the page": ratio(stack(ground), stack(...sentence)),
      "the word on the sentence": ratio(stack(...sentence), stack(...word)),
    }
  }, lit)
  for (const [name, got] of Object.entries(on)) {
    // The washes of the light theme are meant to be thin.
    const need =
      name.includes("text") || name.includes("link")
        ? 4.5
        : theme === "dark"
          ? name.includes("word")
            ? 3
            : 1.7
          : 1.1
    const ok = got >= need
    if (!ok) {
      process.exitCode = 1
    }
    console.log(`${ok ? "ok " : "FAIL"} ${name}: ${got.toFixed(2)}`)
  }
  await leave()
}

// The library with a folder and a text, and the settings.
async function library() {
  const { page, look, button, shut, leave } = await visit()
  await page.goto(`${base}/app/new`, { waitUntil: "load" })
  await page.getByLabel("Text to read aloud").fill(text)
  await page.waitForFunction(() => /^\/app\/text\/\d+$/.test(location.pathname))
  await page.getByRole("link", { name: "Reader", exact: true }).click()
  await page.getByRole("heading", { name: "Library" }).waitFor()
  await button("New folder").click()
  await page.getByLabel("Name of the folder").fill("Articles")
  await look("folder-named")
  await page.keyboard.press("Enter")
  await page.getByRole("dialog").waitFor({ state: "hidden" })
  await look("library")
  await page.getByRole("listitem").first().hover()
  await look("library-hover")
  await button(/^Actions for/)
    .first()
    .click()
  await page.getByRole("menu").waitFor()
  await look("library-actions")
  await shut("menu")
  await page.keyboard.press("x")
  await page.getByRole("checkbox").first().click()
  await look("selecting")
  await page.keyboard.press("m")
  await page.getByRole("dialog").waitFor()
  await look("moving")
  await shut()
  await page.keyboard.press("Delete")
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).waitFor()
  await look("removing")
  await page.keyboard.press("Escape")
  await page.waitForTimeout(300)
  await page.keyboard.press("Escape")

  await button("Settings").click()
  await page.getByRole("heading", { name: "Settings" }).waitFor()
  await look("settings-1")
  const main = page.getByRole("heading", { name: "Settings" })
  await main.hover()
  for (const part of [2, 3, 4]) {
    await page.mouse.wheel(0, 600)
    await page.waitForTimeout(250)
    await look(`settings-${part}`)
  }

  await leave()
}

// A text the voice was not made for, and a PDF with the menu of its pages.
async function others() {
  const { page, look, button, leave } = await visit()
  await page.goto(`${base}/app/new`, { waitUntil: "load" })
  await page
    .getByLabel("Text to read aloud")
    .fill("Перше речення тут. Друге речення йде за ним, і воно трохи довше.")
  await page.getByText(/was not made for/).waitFor()
  await look("hint")
  await page.goto(`${base}/app/`, { waitUntil: "load" })
  await page.locator('input[type="file"]').setInputFiles(pdf)
  await page.waitForFunction(
    () => document.querySelectorAll(".pdf-words span[data-at]").length > 40
  )
  await look("pdf")
  await button(/^Page 1 of/).click()
  await page.getByRole("dialog").waitFor()
  await look("pages")

  await leave()
}

await Promise.all([pages(), texts(), library(), others()])
console.log(
  `${measured} colours measured in the ${theme} theme, ${failed} views short`
)
own?.close()
