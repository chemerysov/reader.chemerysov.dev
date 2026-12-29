// The landing page, from the build (pnpm build first): its header stays in
// sight as the page scrolls, and it is read aloud as the app reads a text,
// from its recording: the same bar, speeds and keys, the sentence and the word
// being heard lit up, a click or a selection read from, and the page following
// the reading. Beside that it is read to its end at 4×, every word lit up in
// order. Nothing it plays is heard.
//   node test/landing.mjs          ENGINE=webkit or firefox for those
import { readFile } from "node:fs/promises"

import { serve } from "../tools/serve.mjs"
import { open } from "./voices.mjs"

const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const narration = JSON.parse(await readFile("src/site/narration.json", "utf8"))
const COUNT = narration.sentences.length
// Every sentence and every word of the recording in its order, as the page
// shows them.
const sentences = narration.sentences.map(({ piece, start, end }) =>
  narration.pieces[piece].slice(start, end)
)
const words = narration.sentences.flatMap((sentence) =>
  sentence.words.map(([from, to]) =>
    narration.pieces[sentence.piece].slice(from, to)
  )
)

function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}
const check = (ok, message) =>
  ok ? console.log(`ok  ${message}`) : fail(message)

const opened = []
async function browse() {
  const visited = await open()
  opened.push(visited.context)
  return visited
}

/** The landing page in a browser of its own, noting what is lit up. */
async function visit({ speed = 1 } = {}) {
  const { context, page, errors } = await browse()
  await context.addInitScript((kept) => {
    if (localStorage.getItem("reader-speed") === null) {
      localStorage.setItem("reader-speed", kept)
    }
  }, String(speed))
  const asked = []
  page.on("request", (request) => asked.push(new URL(request.url()).pathname))
  await page.goto(`${base}/`, { waitUntil: "load" })
  await page.evaluate(() => {
    window.lit = { words: [], sentences: [] }
    // Runs in the page, so it cannot move out of this function.
    // oxlint-disable-next-line unicorn/consistent-function-scoping
    const note = (list, name) => {
      const range = [...(CSS.highlights?.get(name) ?? [])][0]
      // oxlint-disable-next-line typescript/no-base-to-string -- A Range gives its text.
      const text = range?.toString() ?? ""
      if (text !== "" && list.at(-1) !== text) {
        list.push(text)
      }
    }
    const look = () => {
      note(window.lit.words, "reader-word")
      note(window.lit.sentences, "reader-sentence")
      requestAnimationFrame(look)
    }
    look()
  })
  const button = (name) => page.getByRole("button", { name })
  return {
    context,
    page,
    errors,
    asked,
    button,
    listen: button("Listen to this page"),
    bar: page.getByRole("region", { name: "Player" }).locator("> div"),
    lit: () => page.evaluate(() => window.lit),
    speed: () => button(/^Speed/).getAttribute("aria-label"),
    at: (sentence) =>
      page
        .getByText(`Sentence ${sentence} of ${COUNT}`)
        .waitFor({ state: "attached", timeout: 15_000 }),
    /** The middle of the first `text` in what is read, on the screen. */
    pointOf: (text) =>
      page.evaluate((wanted) => {
        for (const piece of document.querySelectorAll("[data-narrated]")) {
          const walker = document.createTreeWalker(piece, NodeFilter.SHOW_TEXT)
          for (let node; (node = walker.nextNode());) {
            const from = node.data.indexOf(wanted)
            if (from !== -1) {
              const range = new Range()
              range.setStart(node, from)
              range.setEnd(node, from + wanted.length)
              const rect = range.getClientRects()[0]
              return {
                x: rect.left + rect.width * 0.45,
                y: rect.top + rect.height / 2,
              }
            }
          }
        }
        throw new Error(`"${wanted}" is not read`)
      }, text),
    highlighted: (name) =>
      page.evaluate(
        (each) =>
          CSS.highlights.get(each)?.values().next().value?.cloneContents()
            .textContent ?? null,
        name
      ),
  }
}

const SPEEDS = "0.75 1 1.25 1.5 1.75 2 2.25 2.5 2.75 3 3.25 3.5 3.75 4"
  .split(" ")
  .map((speed) => `${speed}×`)

async function used() {
  const { page, errors, asked, button, listen, bar, ...the } = await visit()
  await listen.waitFor()
  check(
    (await page.evaluate(() => document.documentElement.dataset.narration)) ===
      "current",
    "the recording reads the page as it stands"
  )
  check(
    !asked.some((path) => path.endsWith(".mp3")),
    "the recording is not fetched until it is asked for"
  )

  // The header stays at the top of the window.
  await page.mouse.move(640, 400)
  await page.mouse.wheel(0, 1600)
  await page.waitForTimeout(400)
  const header = await page.locator("header").boundingBox()
  check(
    header.y === 0 && (await page.evaluate(() => scrollY)) > 1000,
    `the header follows the scroll (at ${header.y})`
  )
  await page.evaluate(() => scrollTo(0, 0))

  // The app's bar, with the app's buttons.
  await listen.click()
  await button("Pause").waitFor({ timeout: 30_000 })
  await page.waitForFunction(() => window.pieces.length > 0)
  const buttons = await bar
    .getByRole("button")
    .evaluateAll((all) =>
      all.map((each) => each.getAttribute("aria-label") ?? each.innerText)
    )
  check(
    /^Previous sentence \/ Pause\s*Space \/ Next sentence \/ Stop \/ Speed, 1×$/.test(
      buttons.join(" / ")
    ),
    `the bar is the app's (${buttons.join(" / ").replaceAll("\n", " ")})`
  )
  const { length, sound } = await page.evaluate(() => {
    const [piece] = window.pieces
    return {
      length: piece.seconds,
      sound:
        piece.samples.findIndex((sample) => Math.abs(sample) >= 0.02) /
        piece.sampleRate,
    }
  })
  const [first] = narration.sentences
  check(
    Math.abs(length - (first.to - first.from)) < 0.005 &&
      Math.abs(sound - (narration.sound - first.from)) < 0.005,
    `a sentence is cut from the recording where it begins and ends (its first sound ${(sound * 1000).toFixed(0)} ms in)`
  )

  // The speeds of the app, from its menu.
  await button(/^Speed/).click()
  await page.getByRole("menuitemradio", { name: "4×" }).waitFor()
  const offered = await page.getByRole("menuitemradio").allInnerTexts()
  check(
    offered.map((each) => each.trim()).join() === SPEEDS.join(),
    `the speeds are the app's (${offered.map((each) => each.trim()).join(", ")})`
  )
  await page.getByRole("menuitemradio", { name: "4×" }).click()
  await page.getByRole("menu").waitFor({ state: "hidden" })
  check((await the.speed()) === "Speed, 4×", "it is read at 4×")
  await page.keyboard.press(",")
  await page.keyboard.press(",")
  await page.keyboard.press(".")
  check(
    (await the.speed()) === "Speed, 3.75×",
    "the comma and the full stop change it"
  )
  for (let i = 0; i < 13; i++) {
    await page.keyboard.press(",")
  }
  check((await the.speed()) === "Speed, 0.75×", "down to 0.75×")
  // In the menu the arrows go the way they point, from the speed set, and
  // stop at its edges.
  await button(/^Speed/).click()
  await page.getByRole("menu").waitFor()
  const lit = []
  for (const key of ["Down", "Right", "Down", "Down", "Left", "Down", "Up"]) {
    await page.keyboard.press(`Arrow${key}`)
    lit.push(await page.evaluate(() => document.activeElement.textContent))
  }
  await page.keyboard.press("Enter")
  await page.getByRole("menu").waitFor({ state: "hidden" })
  check(
    lit.join(" ") === "0.75× 1× 2× 3× 2.75× 3.75× 2.75×" &&
      (await the.speed()) === "Speed, 2.75×",
    `the arrows move through the menu, and Enter chooses (${lit.join(" ")})`
  )
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press(",")
  }

  // The keys of the app, right after a button was pressed too.
  await button("Next sentence").click()
  // The voice may have been past the first sentence, but has just begun this.
  const [, now] = /Sentence (\d+)/.exec(
    await page.getByText(/Sentence \d+ of/).textContent()
  )
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowRight")
  await the.at(Number(now) + 2)
  await page.keyboard.press("ArrowLeft")
  await the.at(Number(now) + 1)
  check(true, "the arrows step from sentence to sentence")
  await page.mouse.click(640, 90)
  await page.keyboard.press("Space")
  await button("Resume").waitFor()
  const held = (await the.lit()).words.length
  await page.waitForTimeout(500)
  check(
    (await the.lit()).words.length <= held + 1 &&
      (await page.evaluate(() => scrollY)) < 700,
    "Space pauses the reading, and does not scroll the page"
  )
  await page.keyboard.press("Space")
  await button("Pause").waitFor()

  const highlights = await page.evaluate(() => typeof Highlight !== "undefined")

  // A sentence pointed at is lit up, and a click on it reads from there.
  const demos = "Most are demos: a box, a button and a file to download."
  const click = async (text) => {
    const point = await the.pointOf(text)
    await page.mouse.click(point.x, point.y)
  }
  await page.mouse.wheel(0, 300)
  await button("Follow reading").waitFor()
  await page.waitForTimeout(400)
  const demo = await the.pointOf("demos")
  await page.mouse.move(demo.x, demo.y)
  await page.waitForTimeout(150)
  if (highlights) {
    check(
      (await the.highlighted("reader-hover")) === demos,
      "pointing at a sentence lights it up"
    )
  }
  await click("demos")
  await the.at(sentences.indexOf(demos) + 1)
  check(
    (await button("Follow reading").count()) === 0,
    "clicking a sentence reads from it, and follows the reading again"
  )

  // Scrolling away offers Follow reading, and F takes it. The page first
  // comes to rest where the click sent it.
  await page.waitForTimeout(800)
  await page.mouse.wheel(0, 1500)
  await button("Follow reading").waitFor()
  await page.waitForTimeout(500)
  const away = await page.evaluate(() => scrollY)
  await page.keyboard.press("f")
  await page.waitForTimeout(1000)
  const back = await page.evaluate(() => scrollY)
  const seen = await the.pointOf("demos")
  check(
    back < away - 300 &&
      seen.y > header.height &&
      seen.y < 500 &&
      (await button("Follow reading").count()) === 0,
    `F brings the reading back into sight (${away} to ${back})`
  )

  // A selection offers to read it, and is read whole and alone. It ends in a
  // long word: the last moment of a reading is heard after its end.
  await page.keyboard.press("Space")
  const from = await the.pointOf("box, a")
  const to = await the.pointOf("download")
  await page.mouse.move(from.x - 8, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
  await button("Read selection").waitFor()
  await page.waitForTimeout(200)
  const offer = await button("Read selection").boundingBox()
  check(
    offer.y > header.height && Math.abs(offer.y - from.y) < 80,
    "a selection offers Read selection beside it"
  )
  await page.evaluate(() => (window.lit.words.length = 0))
  await page.keyboard.press("Enter")
  await page.getByText("Sentence 1 of 1").waitFor({ state: "attached" })
  await bar.waitFor({ state: "hidden", timeout: 15_000 })
  if (highlights) {
    const read = (await the.lit()).words.join(" ")
    check(
      /^box a button and a file to download$/.test(read),
      `and Enter reads it (${read})`
    )
  }

  // Stop ends the reading, and Escape does; the page is as it was.
  await page.evaluate(() => scrollTo(0, 0))
  await listen.click()
  await button("Pause").waitFor()
  await button("Stop").click()
  await bar.waitFor({ state: "hidden" })
  await listen.click()
  await button("Pause").waitFor()
  await page.keyboard.press("Escape")
  await bar.waitFor({ state: "hidden" })
  await page.mouse.move(5, 400)
  check(
    await listen.evaluate((element) => element === document.activeElement),
    "Stop and Escape end the reading, and the focus goes back to its button"
  )
  const still = await the.pointOf("Paste a text")
  await page.mouse.click(still.x, still.y)
  await page.waitForTimeout(300)
  check(await bar.isHidden(), "a click on the page then reads nothing")

  // Leaving the page silences it, for when the browser brings it back.
  await listen.click()
  await button("Pause").waitFor()
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide")))
  await button("Resume").waitFor()
  await page.waitForFunction(() => window.audio.state === "suspended")
  check(true, "leaving the page pauses the reading")
  await page.keyboard.press("Escape")

  // On a phone the bar fits.
  await page.setViewportSize({ width: 390, height: 844 })
  await listen.click()
  await button("Pause").waitFor()
  await page.getByText(`Sentence 1 of ${COUNT}`).waitFor({ state: "attached" })
  const box = await bar.locator("> div").last().boundingBox()
  check(
    box.x >= 0 &&
      box.x + box.width <= 390 &&
      (await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth
      )),
    "the bar fits a phone"
  )
  await button("Stop").click()
  return errors
}

async function readToTheEnd() {
  const { page, errors, listen, bar, ...the } = await visit({
    speed: 4,
  })
  await listen.click()
  await bar.waitFor()
  check((await the.speed()) === "Speed, 4×", "the speed set in the app is kept")
  await page.waitForFunction(() => scrollY > 300, null, { timeout: 30_000 })
  check(true, "the page follows the reading")
  await bar.waitFor({ state: "hidden", timeout: 120_000 })
  const spoken = await page.evaluate(() =>
    window.pieces.reduce((sum, piece) => sum + piece.seconds, 0)
  )
  const whole = narration.sentences.reduce(
    (sum, { from, to }) => sum + to - from,
    0
  )
  check(
    Math.abs(spoken - whole / 4) < 1,
    `all of it was played, at 4× (${spoken.toFixed(1)} s of ${whole.toFixed(1)})`
  )
  if (await page.evaluate(() => typeof Highlight !== "undefined")) {
    const all = await the.lit()
    // At this speed a word of one sound can pass between two looks.
    let at = 0
    const inOrder = all.words.every((word) => {
      at = words.indexOf(word, at) + 1
      return at > 0
    })
    check(
      inOrder && all.words.length >= words.length * 0.9,
      `the words were lit up in their order to the end (${all.words.length} of ${words.length})`
    )
    check(
      all.sentences.join() === sentences.join(),
      `and every sentence (${all.sentences.length} of ${COUNT})`
    )
    check(
      await page.evaluate(() => !CSS.highlights.has("reader-word")),
      "nothing stays lit after the end"
    )
  }
  return errors
}

// Without scripts the page offers no recording, and is whole without it; and
// a recording that does not arrive is said so.
async function without() {
  const { context, page } = await browse()
  await context.route(/\.js(\?|$)/, (route) => route.abort())
  await page.goto(`${base}/`, { waitUntil: "load" })
  check(
    (await page.getByRole("heading", { level: 1 }).isVisible()) &&
      (await page.locator("[data-listen]").isHidden()),
    "without its script the page offers no recording"
  )
  await context.unrouteAll()
  await context.route(/\.mp3$/, (route) => route.abort())
  await page.reload({ waitUntil: "load" })
  await page.getByRole("button", { name: "Listen to this page" }).click()
  await page.getByText("Could not load the voice").waitFor()
  await context.unrouteAll()
  await page.getByRole("button", { name: "Read aloud" }).click()
  await page.getByRole("button", { name: "Pause" }).waitFor()
  check(true, "a recording that did not arrive is said so, and asked for again")
  return []
}

const ended = await Promise.allSettled([used(), readToTheEnd(), without()])
for (const { reason, value } of ended) {
  if (reason !== undefined) {
    fail(String(reason))
  }
  for (const error of value ?? []) {
    fail(`error: ${error.slice(0, 300)}`)
  }
}
await Promise.all(opened.map((context) => context.close()))
own?.close()
