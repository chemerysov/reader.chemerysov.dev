// A page moved by its own links and buttons or by Back and Forward while the
// browser extension reads it: the reading goes on, and the page stays where
// the reader went.
//   pnpm build:extension && node test/extension-jumps.mjs
import {
  bar,
  check,
  finish,
  open,
  press,
  reads,
  same,
  seen,
} from "./extension-context.mjs"

const page = await open("jumps")

const top = () => page.evaluate(() => Math.round(scrollY))
/** Whether the page rests, away from the word read, while the voice goes on. */
async function stays(message) {
  await page.waitForTimeout(400)
  for (let was = -1; was !== (await top()); await page.waitForTimeout(200)) {
    was = await top()
  }
  const before = await top()
  const word = () =>
    page.evaluate(
      () => [...CSS.highlights.get("reader-word")][0]?.startOffset ?? null
    )
  const said = await word()
  await page.waitForTimeout(3500)
  same(await top(), before, message)
  check((await word()) !== said, "while the voice reads on")
  return before
}
/** Whether a word read is in sight: between two words none is lit. */
async function shows() {
  for (let left = 30; left > 0; left--) {
    // oxlint-disable-next-line no-await-in-loop -- One look after another.
    if (await seen(page)) {
      return true
    }
    // oxlint-disable-next-line no-await-in-loop
    await page.waitForTimeout(100)
  }
  return false
}
const follows = () => bar(page).getByRole("button", { name: "Follow reading" })
/** Has the page follow the reading again, or start with it. */
async function readFrom(id) {
  const box = await page.locator(id).boundingBox()
  await page.mouse.click(box.x + 60, box.y + 18)
}

await press(page)
await reads(page, "A valley")
await readFrom("#p1")
await reads(page, "The harbour")
// Read on to the next part, so that the reading itself puts the page where
// Back will return to.
for (const sentence of ["It was", "Every spring", "In winter", "The orchard"]) {
  // oxlint-disable-next-line no-await-in-loop -- One sentence after another.
  await page.keyboard.press("ArrowRight")
  // oxlint-disable-next-line no-await-in-loop
  await reads(page, sentence)
}
await page.waitForTimeout(600)
const left = await top()

await page.locator("#to-2").click()
const note = await stays("a link to a note leaves the page at the note")
check(note > left + 1000, "which is far from the words read")
check(await follows().isVisible(), "and following is offered")

await readFrom("#note-2")
await reads(page, "Second note")
await page.waitForTimeout(600)
await page.goBack()
same(
  Math.abs((await stays("Back leaves the page at the text")) - left) < 300,
  true,
  "where the link was"
)

await page.goForward()
check(
  (await stays("Forward leaves it at the note")) > left + 1000,
  "at the note"
)
await follows().click()
await page.waitForTimeout(600)
check(await shows(), "following again brings the words read into sight")
check(!(await follows().isVisible()), "and is no longer offered")

await page.locator("#back").click()
check(
  (await stays("a button that goes back does so")) < left + 300,
  "to the text"
)

// By a script alone, with nothing in the address.
await page.locator("#note-9").scrollIntoViewIfNeeded()
await readFrom("#note-9")
await reads(page, "Ninth note")
await page.waitForTimeout(600)
await page.locator("#top").click()
same(await stays("a button to the top goes there"), 0, "all the way")

// What opens above the words read moves nothing that is seen.
await page.keyboard.press("Escape")
await page.evaluate(() => scrollTo(0, 0))
await press(page)
await reads(page, "A valley")
await readFrom("#p1")
await reads(page, "The harbour")
await page.waitForTimeout(400)
await page.locator("summary").click()
await page.waitForTimeout(1500)
check(!(await follows().isVisible()), "a part opened does not end following")
await page.keyboard.press("ArrowRight")
await page.keyboard.press("ArrowRight")
await page.waitForTimeout(1500)
check(await shows(), "and the reading is still followed")

await finish()
