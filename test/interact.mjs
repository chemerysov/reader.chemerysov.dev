// The text as a document, from the build (pnpm build first): pasting,
// leaving the field, Done editing or Escape shows it, Edit brings the field
// back, pointing at a sentence lights it up, clicking it reads from there,
// selecting text reads just that, zooming keeps the text in place, Markdown
// is rendered and read as shown, lines ending in an address are read, the
// view follows the reading line by line, and the keys do what their buttons
// do. Nothing it plays is heard.
//   node test/interact.mjs          ENGINE=webkit or firefox for those
import { mkdir, writeFile } from "node:fs/promises"

import { chromium, firefox, webkit } from "playwright"

import { serve } from "../tools/serve.mjs"
import { muted, muteWebAudio } from "./silence.mjs"

const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const engine = process.env.ENGINE ?? "chromium"
const context = await { chromium, firefox, webkit }[
  engine
].launchPersistentContext("", {
  ...muted[engine],
  viewport: { width: 1280, height: 800 },
})
await context.addInitScript(muteWebAudio)
// The library has a check of its own (`test/library.mjs`); here every visit
// starts with an empty field.
await context.addInitScript(() =>
  localStorage.setItem("reader-settings", JSON.stringify({ keepTexts: false }))
)
const page = context.pages()[0] ?? (await context.newPage())
const errors = []
page.on("pageerror", (error) => errors.push(String(error)))
page.on(
  "console",
  (m) =>
    m.type() === "error" &&
    !/\[W:onnxruntime|Refused to apply a stylesheet/.test(m.text()) &&
    errors.push(m.text())
)

function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}
const check = (ok, message) =>
  ok ? console.log(`ok  ${message}`) : fail(message)

const text =
  "The first sentence is here. The second one follows it. The third ends the text."
const field = page.getByLabel("Text to read aloud")
const view = page.getByLabel("Text", { exact: true })
const button = (name) => page.getByRole("button", { name })

// The middle of a stretch of plain text in the view, on the screen.
const pointOf = (start, end) =>
  view.evaluate(
    (element, [from, to]) => {
      const node = element.querySelector("[data-at]").firstChild
      const range = new Range()
      range.setStart(node, from)
      range.setEnd(node, to)
      const rect = range.getClientRects()[0]
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    },
    [start, end]
  )
const highlighted = (highlight) =>
  page.evaluate((name) => {
    const range = CSS.highlights.get(name)?.values().next().value
    return range === undefined ? null : range.cloneContents().textContent
  }, highlight)
// A point on a word in the view, wherever the page has put it: by default
// its middle, or a share of the way in. Chromium starts no drag selection
// from a press exactly halfway across a letter, so drags start elsewhere.
const pointAtWord = (word, share = 0.5) =>
  view.evaluate(
    (element, [wanted, along]) => {
      const walker = element.ownerDocument.createTreeWalker(
        element,
        NodeFilter.SHOW_TEXT
      )
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.data.indexOf(wanted)
        if (at !== -1) {
          const range = new Range()
          range.setStart(node, at)
          range.setEnd(node, at + wanted.length)
          const rect = range.getClientRects()[0]
          return {
            x: rect.left + rect.width * along,
            y: rect.top + rect.height / 2,
          }
        }
      }
      throw new Error(`"${wanted}" is not in the view`)
    },
    [word, share]
  )
// The words and the sentences highlighted one after another in the reading
// that just ended, or ends next. They are noted in the page itself, frame by
// frame, from the moment a reading starts: a short word is lit for a few
// frames, and a look from outside could miss it.
await context.addInitScript(() => {
  const noted = { words: [], sentences: [] }
  window.noted = noted
  let reading = false
  // Runs in the page, so it cannot move out of this function.
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const note = (list, name) => {
    const range = CSS.highlights.get(name)?.values().next().value
    // oxlint-disable-next-line typescript/no-base-to-string -- A Range gives its text.
    const lit = range?.toString()
    if (lit !== undefined && lit !== "" && list.at(-1) !== lit) {
      list.push(lit)
    }
  }
  const look = () => {
    const now = CSS.highlights.has("reader-sentence")
    if (now && !reading) {
      noted.words.length = 0
      noted.sentences.length = 0
    }
    reading = now
    note(noted.words, "reader-word")
    note(noted.sentences, "reader-sentence")
    requestAnimationFrame(look)
  }
  look()
})
async function heard() {
  await page.locator('[data-status="ready"]').waitFor({ timeout: 120_000 })
  return page.evaluate(() => ({
    words: [...window.noted.words],
    sentences: [...window.noted.sentences],
  }))
}
const second = text.indexOf("The second")
const third = text.indexOf("The third")

await page.goto(`${base}/app/new`, { waitUntil: "load" })
await page
  .getByRole("button", { name: /^Voices: / })
  .first()
  .waitFor()

// Pasting into the empty field shows the text to be read.
await field.focus()
await field.dispatchEvent("paste")
await field.fill(text)
await view.waitFor()
check(await field.isHidden(), "pasting into the empty field shows the document")

// Edit brings the field back, with the text and the focus.
await button("Edit text").click()
await field.waitFor()
check(
  (await field.inputValue()) === text &&
    (await field.evaluate((element) => element === document.activeElement)),
  "Edit brings back the field, focused, with the text"
)

// Typing a key that changes the speed elsewhere types it here.
await field.press("End")
await field.press(",")
check(
  (await field.inputValue()) === `${text},` &&
    (await button(/^Speed/).getAttribute("aria-label")) === "Speed, 1×",
  "a comma types into the field and leaves the speed alone"
)
await field.fill(text)

// Leaving the field shows the document, and so do Done editing and Escape,
// which also move the focus to it.
await page.locator("header").click({ position: { x: 300, y: 20 } })
await view.waitFor()
check(true, "leaving the field shows the document")
const viewFocused = () =>
  view.evaluate((element) => element === document.activeElement)
await button("Edit text").click()
await button("Done editing").click()
await view.waitFor()
check(true, "Done editing shows the document")
await button("Edit text").click()
await field.press("Escape")
await view.waitFor()
check(await viewFocused(), "Escape shows the document, focused")

// Pointing at a sentence lights it up.
const secondPoint = await pointOf(second + 4, second + 10)
await page.mouse.move(secondPoint.x, secondPoint.y)
await page.waitForTimeout(100)
check(
  (await highlighted("reader-hover")) === "The second one follows it.",
  "pointing at a sentence lights it up"
)

// The white beside a short text is not the text.
await page.mouse.move(secondPoint.x + 500, secondPoint.y)
await page.waitForTimeout(100)
check(
  (await page.evaluate(() => CSS.highlights.get("reader-hover")?.size)) === 0,
  "pointing at the white beside a sentence lights up nothing"
)
await page.mouse.click(secondPoint.x + 500, secondPoint.y)
await page.waitForTimeout(200)
check((await button("Pause").count()) === 0, "and a click there reads nothing")

// Clicking a sentence reads from it to the end.
await page.mouse.click(secondPoint.x, secondPoint.y)
await page.getByText("Sentence 2 of 3").waitFor({ timeout: 600_000 })
await page.waitForFunction(
  () => CSS.highlights.get("reader-word")?.size > 0,
  null,
  { timeout: 60_000 }
)
check(
  (await highlighted("reader-sentence")) === "The second one follows it.",
  "clicking a sentence reads from it, counted from the start of the text"
)

// Clicking another sentence while reading goes there, in the same reading.
const thirdPoint = await pointOf(third + 4, third + 9)
await page.mouse.click(thirdPoint.x, thirdPoint.y)
await page.getByText("Sentence 3 of 3").waitFor({ timeout: 60_000 })
// The highlight follows a frame or two later.
for (
  let tries = 0;
  tries < 50 &&
  (await highlighted("reader-sentence")) !== "The third ends the text.";
  tries++
) {
  await page.waitForTimeout(100)
}
check(
  (await highlighted("reader-sentence")) === "The third ends the text.",
  "clicking another sentence while reading goes there"
)
await page.locator('[data-status="ready"]').waitFor({ timeout: 60_000 })

// Selecting words offers to read them, and reads only them, whole.
const from = await pointOf(6, 8)
const to = await pointOf(second + 6, second + 8)
await page.mouse.move(from.x, from.y)
await page.mouse.down()
await page.mouse.move(to.x, to.y, { steps: 8 })
await page.mouse.up()
await button("Read selection").waitFor()
check(true, "a selection offers Read selection")
// Beside it Copy copies the words selected, as the browser would, says so
// for a moment and leaves them selected.
await page.evaluate(() => {
  document.addEventListener(
    "copy",
    () => (window.copied = getSelection().toString()),
    { once: true }
  )
})
await button(/^Copy/).click()
await button("Copied").waitFor()
const kept = await page.evaluate(() => getSelection().toString())
check(
  kept.length > 10 && (await page.evaluate(() => window.copied)) === kept,
  `Copy copies what is selected, and leaves it selected ("${kept}")`
)
// The cursor over the text is the one that selects.
const cursor = await page.evaluate(({ x, y }) => {
  const under = document.elementFromPoint(x, y)
  return getComputedStyle(under).cursor
}, to)
check(
  cursor === "auto" || cursor === "text",
  `the cursor over the text is the one for text (${cursor})`
)
await button("Read selection").click()
await page.getByText("Sentence 1 of 2").waitFor({ timeout: 60_000 })
const { words } = await heard()
console.log(`    words read: ${words.join(" ")}`)
check(
  words[0] === "first" && words.at(-1) === "second",
  "Read selection reads the selected words, whole, and stops"
)

// A click that only clears a selection reads nothing.
await page.mouse.move(from.x, from.y)
await page.mouse.down()
await page.mouse.move(to.x, to.y, { steps: 8 })
await page.mouse.up()
await button("Read selection").waitFor()
await page.mouse.click(thirdPoint.x, thirdPoint.y)
await page.waitForTimeout(500)
check(
  (await page.locator('[data-status="ready"]').isVisible()) &&
    (await button("Read selection").isHidden()),
  "a click that clears a selection reads nothing"
)

// Enter reads the selection offered.
await page.mouse.move(from.x, from.y)
await page.mouse.down()
await page.mouse.move(to.x, to.y, { steps: 8 })
await page.mouse.up()
await button("Read selection").waitFor()
await page.keyboard.press("Enter")
await page.getByText("Sentence 1 of 2").waitFor({ timeout: 60_000 })
check(
  (await button("Read selection").count()) === 0,
  "Enter reads the selection offered"
)
await page.keyboard.press("Escape")
await page.locator('[data-status="ready"]').waitFor()

// Zooming makes the text larger, keeps it where the field had it, and is
// kept for the next visit. The pointer is moved off the text first, so that
// no sentence is lit up under it.
await page.mouse.move(5, 5)
await page.keyboard.press("=")
await page.keyboard.press("=")
const size = () =>
  view.evaluate((element) => getComputedStyle(element).fontSize)
check((await size()) === "22px", "= zooms the text, twice to 22px")
const area = await page.locator("main").boundingBox()
const clip = { x: area.x, y: area.y, width: area.width, height: 240 }
const viewShot = await page.screenshot({ clip })
await button("Edit text").click()
await field.waitFor()
await page.mouse.move(5, 5)
// The button's tooltip closes, its fade included.
await page.waitForTimeout(400)
const typed = await page.screenshot({ clip })
await mkdir("test/shots", { recursive: true })
await writeFile(`test/shots/zoom-view-${engine}.png`, viewShot)
await writeFile(`test/shots/zoom-field-${engine}.png`, typed)
const moved = await page.evaluate(
  async ([a, b]) => {
    // Runs in the page, so it cannot move out of this function.
    // oxlint-disable-next-line unicorn/consistent-function-scoping
    const pixels = async (data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes]))
      const canvas = new OffscreenCanvas(image.width, image.height)
      const drawing = canvas.getContext("2d")
      drawing.drawImage(image, 0, 0)
      return drawing.getImageData(0, 0, image.width, image.height).data
    }
    const [x, y] = await Promise.all([pixels(a), pixels(b)])
    let differing = 0
    for (let i = 0; i < x.length; i += 4) {
      const d =
        Math.abs(x[i] - y[i]) +
        Math.abs(x[i + 1] - y[i + 1]) +
        Math.abs(x[i + 2] - y[i + 2])
      if (d > 24) differing++
    }
    return differing
  },
  [viewShot.toString("base64"), typed.toString("base64")]
)
check(moved === 0, `zoomed, the text stays in place (${moved} pixels differ)`)
await page.reload()
await page
  .getByRole("button", { name: /^Voices: / })
  .first()
  .waitFor()
check(
  (await field.evaluate((element) => getComputedStyle(element).fontSize)) ===
    "22px",
  "the text size is kept"
)
await page.evaluate(() => localStorage.removeItem("reader-text-size"))
await page.reload()

// Markdown is rendered, and read as it is shown: headings and list items as
// sentences of their own, the marks left out.
const markdown = [
  "# A heading",
  "",
  "A paragraph with **bold** words and a [link](https://example.com). Its second sentence.",
  "",
  "- The first item",
  "- The second item",
  "",
  "| Name | Age |",
  "|---|---|",
  "| Ada | 36 |",
].join("\n")
await field.focus()
await field.dispatchEvent("paste")
await field.fill(markdown)
await view.waitFor()
check(
  (await view.locator("h1").textContent()) === "A heading" &&
    (await view.locator("strong").textContent()) === "bold" &&
    (await view.locator("li").count()) === 2 &&
    (await view.locator("td").count()) === 2,
  "Markdown is rendered"
)

const bold = await pointAtWord("bold")
await page.mouse.move(bold.x, bold.y)
await page.waitForTimeout(100)
check(
  (await highlighted("reader-hover")) ===
    "A paragraph with bold words and a link.",
  "pointing at Markdown lights up its sentence, across the marks"
)

// A link opens apart and reads nothing; it goes nowhere in the check.
await context.route("https://example.com/**", (route) => route.abort())
const popup = page.waitForEvent("popup")
await view.getByRole("link", { name: "link" }).click()
await (await popup).close()
await page.waitForTimeout(300)
check(
  (await highlighted("reader-sentence")) === null &&
    !(await page.getByText(/^Sentence \d/).isVisible()) &&
    (await button("Pause").count()) === 0,
  "a link opens apart and reads nothing"
)

const item = await pointAtWord("second item")
await page.mouse.click(item.x, item.y)
await page.getByText(/Sentence [2-9] of/).waitFor({ timeout: 60_000 })
await page.waitForFunction(
  () => CSS.highlights.get("reader-word")?.size > 0,
  null,
  { timeout: 60_000 }
)
check(
  (await highlighted("reader-sentence")) === "The second item",
  "clicking a list item reads from it, as a sentence of its own"
)
const fromItem = await heard()
console.log(`    words read: ${fromItem.words.join(" ")}`)
// A row's range spans its cells, whose text runs together.
check(
  fromItem.sentences.join(" / ") === "The second item / NameAge / Ada36" &&
    !fromItem.words.some((word) => /[|#*]/.test(word)),
  `the table after it is read row by row, with no marks (${fromItem.sentences.join(" / ")})`
)

const selectFrom = await pointAtWord("paragraph", 0.27)
const selectTo = await pointAtWord("words", 0.63)
await page.mouse.move(selectFrom.x, selectFrom.y)
await page.mouse.down()
await page.mouse.move(selectTo.x, selectTo.y, { steps: 8 })
await page.mouse.up()
await button("Read selection").click()
const { words: selectedWords } = await heard()
console.log(`    words read: ${selectedWords.join(" ")}`)
check(
  selectedWords.join(" ") === "paragraph with bold words",
  "a selection across bold text reads just those words"
)

await button("Edit text").click()
check(
  (await field.inputValue()) === markdown,
  "Edit shows the Markdown as it was written"
)

// A line that ends in an email or web address is read, and so are the lines
// after it: kokoro-js's own splitter never got past such a line.
await page.reload()
await field.focus()
await field.dispatchEvent("paste")
await field.fill(
  "Write to ada@example.com\nOr see https://example.com\nThe end."
)
await view.waitFor()
await button("Read aloud").click()
const { sentences: lineSentences } = await heard()
check(
  lineSentences.join(" / ") ===
    "Write to ada@example.com / Or see https://example.com / The end.",
  `lines ending in an email or web address are read (${lineSentences.join(" / ")})`
)

// The view holds the line being read a third of the way down, moving with
// each line. Scrolling by hand stops that and offers Follow reading, which
// brings the reading back, as F does.
await page.reload()
const lines = Array.from(
  { length: 60 },
  (_, index) => `Line ${index + 1} is a short sentence.`
).join("\n")
await field.focus()
await field.dispatchEvent("paste")
await field.fill(lines)
await view.waitFor()
const scrollTop = () => view.evaluate((element) => element.scrollTop)
const reached = (line) =>
  page.waitForFunction(
    (wanted) =>
      CSS.highlights
        .get("reader-sentence")
        ?.values()
        .next()
        .value?.cloneContents().textContent === wanted,
    `Line ${line} is a short sentence.`,
    { timeout: 60_000 }
  )
// How far the sentence being read is from a third of the way down.
const offHold = () =>
  page.evaluate(() => {
    const range = CSS.highlights.get("reader-sentence")?.values().next().value
    const box = document
      .querySelector('[aria-label="Text"]')
      .getBoundingClientRect()
    return range.getBoundingClientRect().top - box.top - box.height / 3
  })
const start = await pointAtWord("Line 18 is", 0.3)
await page.mouse.click(start.x, start.y)
await reached(22)
await page.waitForTimeout(800)
const at22 = { top: await scrollTop(), off: await offHold() }
await reached(23)
await page.waitForTimeout(800)
const at23 = { top: await scrollTop(), off: await offHold() }
console.log(`    off the hold: ${at22.off.toFixed(1)}, ${at23.off.toFixed(1)}`)
check(
  Math.abs(at22.off) < 4 && Math.abs(at23.off) < 4 && at23.top > at22.top,
  "the view holds the line being read a third down, moving with each line"
)
await page.mouse.move(640, 400)
await page.mouse.wheel(0, 700)
await page.waitForTimeout(600)
const scrolledTo = await scrollTop()
await button("Follow reading").waitFor({ timeout: 5000 })
await reached(24)
check(
  Math.abs((await scrollTop()) - scrolledTo) < 2,
  "scrolling by hand stops the following, and offers Follow reading"
)
await mkdir("test/shots", { recursive: true })
await page.screenshot({ path: `test/shots/follow-${engine}.png` })
await button("Follow reading").click()
await page.waitForTimeout(1000)
const inSight = await page.evaluate(() => {
  const range = CSS.highlights.get("reader-sentence")?.values().next().value
  const box = document
    .querySelector('[aria-label="Text"]')
    .getBoundingClientRect()
  const rect = range?.getBoundingClientRect()
  return rect !== undefined && rect.top >= box.top && rect.bottom <= box.bottom
})
check(
  inSight && (await button("Follow reading").count()) === 0,
  "Follow reading brings the reading back into sight"
)
await page.mouse.wheel(0, 700)
await button("Follow reading").waitFor({ timeout: 5000 })
await page.keyboard.press("f")
await page.waitForTimeout(1000)
check(
  (await button("Follow reading").count()) === 0 &&
    Math.abs(await offHold()) < 40,
  "F follows the reading again"
)

// Space pauses and resumes, and the arrows step from sentence to sentence.
const sentence = async () =>
  Number(
    /Sentence (\d+)/.exec(
      await page.locator("main output").last().innerText()
    )?.[1]
  )
await view.focus()
await page.keyboard.press("Space")
await button("Resume").waitFor()
await page.keyboard.press("Space")
await button("Pause").waitFor()
check(true, "Space pauses and resumes")
// A button pressed with the mouse keeps the focus, and Space is still the
// reading's.
await page.getByRole("button", { name: "Next sentence" }).click()
await page.keyboard.press("Space")
await page.getByRole("button", { name: "Resume" }).waitFor()
const stopped = await page.locator("output").first().innerText()
await page.waitForTimeout(300)
check(
  (await page.locator("output").first().innerText()) === stopped &&
    (await page.getByRole("button", { name: "Resume" }).isVisible()),
  "Space pauses after a button was pressed with the mouse"
)
await page.keyboard.press("Space")
await page.getByRole("button", { name: "Pause" }).waitFor()
const at = await sentence()
await page.keyboard.press("ArrowRight")
await page.waitForFunction(
  (was) =>
    document
      .querySelector("main")
      ?.innerText.includes(`Sentence ${was + 1} of`),
  at,
  { timeout: 10_000 }
)
await page.keyboard.press("ArrowLeft")
await page.waitForFunction(
  (was) =>
    document.querySelector("main")?.innerText.includes(`Sentence ${was} of`),
  at,
  { timeout: 10_000 }
)
check(true, "the arrows step a sentence forward and back")

// ? lists the keys; E edits the text, which stops the reading.
await page.keyboard.press("?")
const about = page.getByRole("dialog", { name: "Keyboard" })
await about.waitFor()
check(await about.getByText("Edit the text").isVisible(), "? lists the keys")
await page.keyboard.press("Escape")
await about.waitFor({ state: "hidden" })
await page.keyboard.press("e")
await field.waitFor()
check(
  (await field.evaluate((element) => element === document.activeElement)) &&
    (await button("Pause").count()) === 0,
  "E edits the text and stops the reading"
)

// The comma and the full stop change the speed, with Shift or without, and
// in a layout that types other letters with those keys.
await page.keyboard.press("Escape")
await view.waitFor()
const speed = () => button(/^Speed/).getAttribute("aria-label")
const press = (key, code) =>
  page.evaluate(
    ([k, c]) =>
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: k, code: c, bubbles: true })
      ),
    [key, code]
  )
const speeds = [await speed()]
await page.keyboard.press(".")
speeds.push(await speed())
await page.keyboard.press(",")
speeds.push(await speed())
await page.keyboard.press(">")
speeds.push(await speed())
await page.keyboard.press("<")
speeds.push(await speed())
await press("ю", "Period")
speeds.push(await speed())
await press("б", "Comma")
speeds.push(await speed())
check(
  speeds.join(" ") ===
    "Speed, 1× Speed, 1.25× Speed, 1× Speed, 1.25× Speed, 1× Speed, 1.25× Speed, 1×",
  `the comma and the full stop change the speed, in a Cyrillic layout too (${speeds.join(" ")})`
)
// A letter's key works by its place when the layout types another letter.
await press("м", "KeyV")
const byPlace = page.getByRole("dialog", { name: "Voices" })
await byPlace.waitFor()
await page.keyboard.press("Escape")
await byPlace.waitFor({ state: "hidden" })
check(true, "a letter's key works in a Cyrillic layout")

// V, L and S open the voices, the library and the settings; the logo opens
// the library too, and the text's name in the header leads back.
await page.keyboard.press("v")
const voices = page.getByRole("dialog", { name: "Voices" })
await voices.waitFor()
await page.keyboard.press("Escape")
await voices.waitFor({ state: "hidden" })
await page.keyboard.press("l")
await page.getByRole("heading", { name: "Library" }).waitFor()
const inLibrary = new URL(page.url()).pathname
await page.keyboard.press("l")
await view.waitFor()
await page.getByRole("link", { name: "Reader" }).click()
await page.getByRole("heading", { name: "Library" }).waitFor()
await page.locator("header a[href='/app/new']").click()
await view.waitFor()
check(
  inLibrary === "/app/" && new URL(page.url()).pathname === "/app/new",
  "L and the logo open the library, and the text's name leads back"
)
await page.keyboard.press("s")
await page.getByRole("heading", { name: "Settings" }).waitFor()
const address = new URL(page.url()).pathname
await page.keyboard.press("s")
await view.waitFor()
check(
  address === "/app/settings" && new URL(page.url()).pathname === "/app/new",
  "V, L and S open the voices, the library and the settings"
)

// N starts a new text.
await page.keyboard.press("n")
await field.waitFor()
check((await field.inputValue()) === "", "N starts a new text")

// The numbers that point to a source are shown and not read; what stands in
// brackets is read until the settings say otherwise.
await field.fill(
  "Sets rose 18% [7] in a year (the sixth in a row). Revenue too."
)
await page.keyboard.press("Escape")
await view.waitFor()
await page.keyboard.press("Space")
await page.getByText("1 / 2").waitFor({ timeout: 60_000 })
const marked = await heard()
check(
  marked.words.some((word) => word.includes("7")) &&
    marked.words.includes("sixth"),
  `a number that points to a source is read (${marked.words.join(" ")})`
)
/** Turns a setting over and reads the text again from its start. */
async function readWith(setting) {
  await page.keyboard.press("s")
  await page.getByRole("heading", { name: "Settings" }).waitFor()
  await page.getByRole("switch", { name: setting }).click()
  await page.keyboard.press("s")
  await view.waitFor()
  await page.keyboard.press("Space")
  await page.getByText("1 / 2").waitFor({ timeout: 60_000 })
  return heard()
}
const unmarked = await readWith("Reference numbers, [1] or ¹")
check(
  !unmarked.words.some((word) => word.includes("7")) &&
    unmarked.words.includes("sixth") &&
    (await view.innerText()).includes("[7]"),
  `the settings have such a number shown and not read (${unmarked.words.join(" ")})`
)
const bare = await readWith("Text in ( )")
check(
  !bare.words.some((word) => word.includes("7")) &&
    !bare.words.includes("sixth") &&
    bare.words.includes("Revenue"),
  `and leave out what stands in ( ) (${bare.words.join(" ")})`
)

if (errors.length > 0) fail(`errors: ${errors.join(" | ")}`)
await context.close()
own?.close()
