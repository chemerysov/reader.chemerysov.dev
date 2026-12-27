// What the browser extension reads of a page (pnpm build:extension first):
// everything the page says as the settings start out, less what is switched
// off; where a reading starts; and, with the extension loaded in Chromium,
// notes and closed sections, which are opened as they are read, and the
// switches in the settings.
//   node test/extension-text.mjs
//   SHOTS=1                        also pictures, in ./test/shots/
import { fileURLToPath } from "node:url"

import { chromium } from "playwright"
import { build } from "vite"

import {
  check,
  context,
  finish,
  frame,
  id,
  lit,
  open,
  press,
  reads,
  same,
  shot,
  site,
  watch,
} from "./extension-context.mjs"
import { muted } from "./silence.mjs"

// What is read of a page, by the extension's own code run in the page.

const made = await build({
  configFile: false,
  logLevel: "silent",
  resolve: {
    alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  },
  build: {
    write: false,
    minify: false,
    lib: {
      entry: fileURLToPath(
        new URL("../extension/src/page-text.ts", import.meta.url)
      ),
      formats: ["iife"],
      name: "ReaderPage",
    },
  },
})
const code = (Array.isArray(made) ? made[0] : made).output[0].code

// What the settings can switch off.
const SWITCHES = [
  "readAround",
  "readButtons",
  "readCaptions",
  "readCharts",
  "readFootnotes",
  "readFormulas",
  "readHidden",
  "readMarks",
  "readPictures",
  "readReferences",
  "readTables",
]
const switched = (on) => Object.fromEntries(SWITCHES.map((key) => [key, on]))

// What is read of each page as the settings start out, and with all of them
// switched off.
const READ = {
  article: {
    on: [
      "Home Stories About",
      "The lighthouse keeper",
      "By Mara Lindqvist",
      "The keeper climbed the stairs at dusk, as he had every evening for thirty years. [1] The lamp was already warm. He trimmed the wick and watched the sea.",
      'Dr. Hale had written to him in March. "Come to the mainland," the letter said. He never answered.',
      "Related: ten more stories about the sea.",
      "The storm",
      "On the third night the wind turned. Waves broke over the rock (as they had in 1912) and the glass shook.",
      "First he lit the lamp.",
      "Then he rang the bell.",
      "Share this story",
      "A note on the text",
      "Closed notes are read, once opened.",
      "Year: 1910; Ships: 412; Wrecks: 3.",
      "Year: 1911; Ships: 398; Wrecks: 1.",
      "lamp.light()",
      "bell.ring()",
      "By morning the sea was calm. The keeper slept.",
      "Far below the fold there is one more paragraph. It ends the story.",
      "Copyright the lighthouse press.",
    ],
    off: [
      "The lighthouse keeper",
      "By Mara Lindqvist",
      "The keeper climbed the stairs at dusk, as he had every evening for thirty years. The lamp was already warm. He trimmed the wick and watched the sea.",
      'Dr. Hale had written to him in March. "Come to the mainland," the letter said. He never answered.',
      "The storm",
      "On the third night the wind turned. Waves broke over the rock (as they had in 1912) and the glass shook.",
      "First he lit the lamp.",
      "Then he rang the bell.",
      "A note on the text",
      "lamp.light()",
      "bell.ring()",
      "By morning the sea was calm. The keeper slept.",
      "Far below the fold there is one more paragraph. It ends the story.",
    ],
  },
  plain: {
    on: [
      "Home Notes",
      "Harbour notes",
      "The tide tables are printed each spring.",
      "They are free at the harbour office.",
      "Popular: knots, flags and fog signals.",
      "High water: 06:12.",
      "Low water: 12:31.",
      "Boats under ten metres moor on the east wall.",
      "Larger boats ask the harbour master.",
      "Fuel is sold on weekdays.",
      "A long list of links follows, which is a menu whatever it is called:",
      "Anchorage",
      "Berths",
      "Charts",
      "Dues",
      "Engineers",
      "Ferries",
      "That is all for this week.",
      "Published by the harbour board.",
    ],
    off: [
      "Harbour notes",
      "The tide tables are printed each spring.",
      "They are free at the harbour office.",
      "Boats under ten metres moor on the east wall.",
      "Larger boats ask the harbour master.",
      "Fuel is sold on weekdays.",
      "A long list of links follows, which is a menu whatever it is called:",
      "That is all for this week.",
    ],
  },
  notes: {
    on: [
      "Works",
      "The argument",
      "Escaping would wrong the city.",
      "Who argues this",
      "The laws argue this, not Socrates.",
      "The verdict was unjust, says Crito, and he is sad.",
      "The judgement of a court.",
      "He must stay.",
      "So the dialogue ends.",
      "This comes into sight as the page scrolls.",
      "The SEP (Stanford Encyclopedia) agrees, and the SEP is read. Checked.",
      "Checked in December",
      "Here a = 2 holds. 1",
      "A prison cell at dawn",
      "Drawn in 1787.",
      "Crito: 52%.",
      "Laws: 48%.",
      "More on this",
      "It opens in a box.",
      "The sources in short",
      "Two works were read.",
      "1. As Crito says.",
      "Plato, Crito.",
      "Written by AI. Which works, and by what right.",
    ],
    off: [
      "The argument",
      "Escaping would wrong the city.",
      "The verdict was unjust, says Crito, and he is sad.",
      "He must stay.",
      "This comes into sight as the page scrolls.",
      "The SEP agrees, and the SEP is read. Checked.",
      "Here holds.",
      "The sources in short",
    ],
  },
  links: {
    on: [
      "A new light for the northern rock.",
      "Why fog signals fell silent.",
      "The last keeper retires.",
      "Charts of the outer banks, redrawn.",
      "A lens made in 1870 goes on show.",
      "Storm season starts early.",
      "How a lamp is trimmed.",
    ],
  },
  empty: { on: [], off: [] },
}

{
  const browser = await chromium.launch(muted.chromium)
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  watch(page, "text")
  for (const [name, both] of Object.entries(READ)) {
    await page.goto(`${site.url}/${name}.html`)
    await page.evaluate(code)
    for (const [way, wanted] of Object.entries(both)) {
      const { spoken, mapped } = await page.evaluate(
        (chosen) => {
          const read = window.ReaderPage.readPage(chosen)
          return {
            spoken: read.spoken,
            // Every run is at its place in what is read, letter for letter.
            mapped: read.runs.every(
              (run) =>
                read.spoken
                  .slice(run.at, run.at + run.node.length)
                  .replace(/\s/g, " ") === run.node.data.replace(/\s/g, " ")
            ),
          }
        },
        switched(way === "on")
      )
      const lines = spoken
        .split("\n")
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter((line) => line !== "")
      same(
        lines.join("\n"),
        wanted.join("\n"),
        `${name}, ${way === "on" ? "everything" : "switched off"}: what is read`
      )
      check(mapped, `${name}: every run is at its place`)
    }
  }
  await page.goto(`${site.url}/article.html`)
  await page.evaluate(code)
  const top = await page.evaluate((wanted) => {
    const { ReaderPage } = window
    const read = ReaderPage.readPage(wanted)
    const at = ReaderPage.firstInSight(read, ReaderPage.covered())
    document
      .querySelector("article > p:last-child")
      .scrollIntoView({ block: "center" })
    const lower = ReaderPage.firstInSight(read, ReaderPage.covered())
    return {
      covered: ReaderPage.covered(),
      first: read.spoken.slice(at, at + 21),
      lower: read.spoken.slice(lower, lower + 14),
    }
  }, switched(true))
  same(top.covered, 56, "the header that stays is measured")
  same(
    top.first,
    "The lighthouse keeper",
    "a page at its top starts at its start"
  )
  same(
    top.lower,
    "Far below the ",
    "a page scrolled starts at what is in sight"
  )
  await browser.close()
}

// Notes that open under the mouse, buttons and closed sections.
const notes = await open("notes")
/** Steps on until a sentence is read. */
async function stepTo(sentence) {
  for (let i = 0; i < 40; i++) {
    if ((await lit(notes)).sentence?.startsWith(sentence)) {
      return
    }
    await notes.keyboard.press("ArrowRight")
    await notes.waitForTimeout(150)
  }
  await reads(notes, sentence)
}
const note = notes.locator(".note-body")
await press(notes)
await reads(notes, "The argument")
await notes.keyboard.press("ArrowRight")
await reads(notes, "Escaping would wrong the city.")
await notes.keyboard.press("ArrowRight")
await reads(notes, "Who argues this")
check(!(await note.isVisible()), "the name of a note is read, the note closed")
await reads(notes, "The laws argue this, not Socrates.")
check(await note.isVisible(), "the note is opened as it is read")
await shot(notes, "note")
await reads(notes, "The verdict")
await note.waitFor({ state: "hidden" })
check(
  await note.evaluate((element) => !element.hasAttribute("style")),
  "and closed after, as it was"
)
await stepTo("Two works were read.")
check(
  await notes.evaluate(() => document.querySelector("details").open),
  "a closed section is opened to be read"
)
await notes.waitForFunction(() => {
  const range = CSS.highlights.get("reader-sentence")?.values().next().value
  const box = range?.getBoundingClientRect()
  return box !== undefined && box.top >= 0 && box.bottom <= innerHeight
})
check(true, "and what it holds is in sight")
await stepTo("Which works, and by what right")
await notes.waitForTimeout(400)
check(
  await notes.evaluate(() => {
    const range = CSS.highlights.get("reader-sentence").values().next().value
    const bar = document
      .querySelector("reader-extension")
      .shadowRoot.querySelector("section > *")
    return (
      range.getBoundingClientRect().bottom < bar.getBoundingClientRect().top
    )
  }),
  "the last line of the page is read clear of the bar"
)
await shot(notes, "end")
const tall = await notes.evaluate(() => document.documentElement.scrollHeight)
await notes.keyboard.press("Escape")
await frame(notes).waitFor({ state: "detached" })
check(
  (await notes.evaluate(() => document.documentElement.scrollHeight)) < tall,
  "and the page is as long as it was after"
)
check(
  await notes.evaluate(() => !document.querySelector("details").open),
  "and closed again when the reading ends"
)

// What the reader switches off is not read the next time.
const choices = await context.newPage()
watch(choices, "settings")
await choices.goto(`chrome-extension://${id}/options.html`)
await choices.getByRole("heading", { name: "What is read" }).waitFor()
same(
  await choices.getByRole("switch", { checked: false }).count(),
  0,
  "everything is read as the settings start out"
)
for (const name of ["Notes and sections that open", "Buttons"]) {
  await choices.getByRole("switch", { name }).click()
}
await shot(choices, "choices")
await notes.evaluate(() => scrollTo(0, 0))
await press(notes)
await reads(notes, "The argument")
await notes.keyboard.press("ArrowRight")
await reads(notes, "Escaping would wrong the city.")
await notes.keyboard.press("ArrowRight")
await reads(notes, "The verdict")
check(true, "notes and buttons switched off are left out")
await notes.keyboard.press("Escape")
await notes.close()
for (const name of ["Notes and sections that open", "Buttons"]) {
  await choices.getByRole("switch", { name }).click()
}
await choices.close()

await finish()
