// Pages that show one text at a time or move sideways, read by the browser
// extension (pnpm build:extension first): every slide is read, and what is
// heard is brought into sight with the page's own means.
//   node test/extension-slides.mjs           all of it, or a part by its name:
//   node test/extension-slides.mjs wheel     buttons, keys, nested, wheel or sideways
import {
  bar,
  check,
  context,
  finish,
  lit,
  press,
  reads,
  same,
  site,
  watch,
} from "./extension-context.mjs"

/** Whether the word heard is in sight, once the page has moved. */
const comes = (page) =>
  page
    .waitForFunction(
      () => {
        const word = CSS.highlights.get("reader-word")?.values().next().value
        const box = word?.getBoundingClientRect()
        return (
          box !== undefined &&
          box.width > 0 &&
          box.left >= 0 &&
          box.right <= innerWidth &&
          box.top >= 0 &&
          box.bottom <= innerHeight - 80 &&
          // Not under another part of the page, or cut off by a frame.
          word.startContainer.parentElement.contains(
            document.elementFromPoint(
              (box.left + box.right) / 2,
              (box.top + box.bottom) / 2
            )
          )
        )
      },
      null,
      { timeout: 6000 }
    )
    .then(
      () => true,
      () => false
    )

async function start(name) {
  const page = await context.newPage()
  watch(page, name)
  await page.goto(`${site.url}/${name}`)
  return page
}

/** Steps through sentences, each of which has to come into sight. */
async function follow(page, sentences, key = "ArrowRight") {
  const missed = []
  for (const sentence of sentences) {
    // oxlint-disable-next-line no-await-in-loop -- One sentence after another.
    if ((await lit(page)).sentence?.startsWith(sentence) !== true) {
      // oxlint-disable-next-line no-await-in-loop
      await page.keyboard.press(key)
      // oxlint-disable-next-line no-await-in-loop
      await reads(page, sentence)
    }
    // oxlint-disable-next-line no-await-in-loop
    if (!(await comes(page))) {
      missed.push(sentence)
    }
  }
  return missed.join(" ")
}

const DECK = [
  "Winter keeps",
  "Nobody sails.",
  "Spring opens",
  "The first boats",
  "Summer fills",
  "Every berth",
  "Autumn empties",
  "The lamps",
]

const [part] = process.argv.slice(2)
const isAsked = (name) => part === undefined || part === name

for (const by of ["buttons", "keys", "nested", "wheel"].filter(isAsked)) {
  const page = await start(`deck.html?by=${by}`)
  await press(page)
  await reads(page, "Four seasons")
  same(
    await follow(page, DECK),
    "",
    by === "nested"
      ? "slides within a slide follow the voice"
      : `slides turned by ${by} follow the voice`
  )
  same(
    await follow(page, DECK.slice(2, 7).toReversed(), "ArrowLeft"),
    "",
    "and back again"
  )
  same(await page.evaluate(() => window.scrolls), 0, "the page never scrolls")

  if (by === "buttons" || by === "wheel") {
    // The reader turns the page, and is left there until asked otherwise.
    const shown = () =>
      page.evaluate(() =>
        [...document.querySelectorAll(".slide")].findIndex((slide) =>
          slide.classList.contains("on")
        )
      )
    const before = await shown()
    if (by === "wheel") {
      await page.mouse.move(400, 300)
      await page.mouse.wheel(0, 200)
    } else {
      await page.locator("nav li button").nth(3).click()
    }
    // A turn of the wheel reaches the page a moment later.
    await page.waitForFunction(
      (was) =>
        !document.querySelectorAll(".slide")[was].classList.contains("on"),
      before
    )
    const turned = await shown()
    await page.waitForTimeout(1500)
    same(await shown(), turned, "a page turned by hand stays there")
    await bar(page).getByRole("button", { name: "Follow reading" }).click()
    check(await comes(page), "until the reading is followed again")
  }
  await page.close()
}

if (isAsked("buttons")) {
  const page = await start("deck.html")
  await page.evaluate(() => window.turnTo(2))
  await press(page)
  await reads(page, "Summer fills")
  check(true, "a page of slides is read from the slide it shows")
  await page.close()
}

if (isAsked("sideways")) {
  const page = await start("sideways.html")
  await press(page)
  await reads(page, "Sideways")
  same(
    await follow(page, [
      "First in the carousel.",
      "Second in the carousel.",
      "Buy it",
      "Third in the carousel.",
      "Between the two.",
      "First in the row.",
      "Second in the row.",
      "Third in the row.",
      "First drawn along.",
      "Second drawn along.",
      "Third drawn along.",
      "After all of it.",
    ]),
    "",
    "what stands to the side comes into sight"
  )
  same(
    await follow(
      page,
      ["Third drawn along.", "Second drawn along.", "First drawn along."],
      "ArrowLeft"
    ),
    "",
    "and back again"
  )
  same(
    await page.evaluate(() => window.bought),
    0,
    "no button of a slide is pressed"
  )
  await page.close()
}

await finish()
