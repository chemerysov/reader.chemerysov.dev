// The library's folders and what is done with several texts at once, from
// the build (pnpm build first): folders in folders, each at an address of
// its own, named, moved and removed with what is in them; what is new goes in
// the folder in sight; texts are selected one by one, by a range, all at once
// and by the keys, and moved or removed together; lines are dragged onto a
// folder and onto the way above; several files are added at once; a search looks in the folders too; and a
// library kept before there were folders is all there.
//   node test/folders.mjs          ENGINE=webkit or firefox for those
//   SHOTS=1                        also pictures, in ./test/shots/
import { join } from "node:path"

import { serve } from "../tools/serve.mjs"
import { fixtures, PAPER } from "./fixtures.mjs"
import { ask, remove } from "./items.mjs"
import { open } from "./voices.mjs"

const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const files = await fixtures()
const engine = process.env.ENGINE ?? "chromium"
const { context, page, errors } = await open({ settings: {} })
page.setDefaultTimeout(15_000)

function fail(message) {
  console.log(`FAIL ${message}`)
  process.exitCode = 1
}
const check = (ok, message) =>
  ok ? console.log(`ok  ${message}`) : fail(message)
const heading = (name) => page.getByRole("heading", { name, exact: true })
const list = page.getByRole("list", { name: "Texts" })
const line = (name) => list.getByRole("listitem").filter({ hasText: name })
const dialog = page.getByRole("dialog")
const bar = page.getByRole("toolbar", { name: "Selected" })
const mod = await page.evaluate(() =>
  /Mac/.test(navigator.userAgent) ? "Meta" : "Control"
)
const path = () => new URL(page.url()).pathname
const names = () =>
  list.locator("li a > span:nth-child(2) > span:first-child").allInnerTexts()
/** Waits for the lines to be these, in this order. */
async function lists(wanted, message) {
  let found = []
  for (let i = 0; i < 40; i++) {
    found = await names()
    if (found.join("|") === wanted.join("|")) {
      break
    }
    await page.waitForTimeout(100)
  }
  check(
    found.join("|") === wanted.join("|"),
    `${message} (${found.join(", ")})`
  )
}
async function shot(name) {
  if (process.env.SHOTS) {
    for (const [size, width, height] of [
      ["computer", 1280, 800],
      ["phone", 390, 844],
    ]) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(350)
      await page.screenshot({
        path: `test/shots/${name}-${size}-${engine}.png`,
      })
    }
    await page.setViewportSize({ width: 1280, height: 800 })
  }
}
async function newFolder(name) {
  await page.getByRole("button", { name: "New folder" }).click()
  await dialog.getByLabel("Name of the folder").fill(name)
  await page.keyboard.press("Enter")
  await dialog.waitFor({ state: "hidden" })
}

// A library as it was kept before there were folders.
await page.goto(`${base}/legal/`, { waitUntil: "load" })
await page.evaluate(
  () =>
    new Promise((resolve, reject) => {
      // Dexie's version 4 is the browser's 40.
      const request = indexedDB.open("reader", 40)
      request.addEventListener("error", () => reject(request.error))
      request.addEventListener("upgradeneeded", () => {
        const db = request.result
        const entries = db.createObjectStore("entries", {
          keyPath: "id",
          autoIncrement: true,
        })
        entries.createIndex("updated", "updated")
        const bodies = db.createObjectStore("bodies", { keyPath: "id" })
        db.createObjectStore("files", { keyPath: "id" })
        db.createObjectStore("pages", { keyPath: ["id", "page"] }).createIndex(
          "id",
          "id"
        )
        db.createObjectStore("books", { keyPath: "id" })
        db.createObjectStore("pictures", {
          keyPath: ["id", "name"],
        }).createIndex("id", "id")
        for (const [i, title] of [
          "Alpha",
          "Beta",
          "Gamma",
          "Delta",
          "Epsilon",
          "Zeta",
        ].entries()) {
          entries.put({
            id: i + 1,
            title,
            preview: `The words of ${title}.`,
            length: 20,
            created: 1000,
            updated: Date.now() - i * 60_000,
            progress: i / 5,
          })
          bodies.put({
            id: i + 1,
            text: `${title}\n\nThe words of ${title}.`,
            position: 0,
          })
        }
      })
      request.addEventListener("success", () => {
        request.result.close()
        resolve()
      })
    })
)
await page.goto(`${base}/app/`, { waitUntil: "load" })
await heading("Library").waitFor()
await lists(
  ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"],
  "a library kept before there were folders is all there"
)

// Folders, one in the other.
await newFolder("Novels")
await page.keyboard.press("Shift+N")
await dialog.getByLabel("Name of the folder").fill("novels")
await page.keyboard.press("Enter")
await lists(
  ["Novels", "novels 2", "Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"],
  "folders stand before the texts, and a name taken gets a number"
)
await ask(page, "novels 2", "Rename")
const field = dialog.getByLabel("Name of the folder")
check((await field.inputValue()) === "novels 2", "a folder is renamed")
await field.fill("Articles")
await page.keyboard.press("Enter")
await line("Articles").waitFor()
await line("Novels").getByRole("link").click()
await heading("Novels").waitFor()
check(
  /^\/app\/folder\/\d+$/.test(path()) &&
    (await page.title()) === "Novels · Reader",
  `a folder has an address of its own (${path()})`
)
await page.getByText("Books, documents, web pages").waitFor()
await shot("folder-empty")
await newFolder("Russian")
await line("Russian").getByRole("link").click()
await heading("Russian").waitFor()
const deep = path()

// What is new goes in the folder in sight, and the way back leads there.
await page.keyboard.press("n")
await page.getByLabel("Text to read aloud").fill("Written in Russian\n\nIn it.")
await page.waitForFunction(() => /^\/app\/text\/\d+$/.test(location.pathname))
await page.keyboard.press("Escape")
await page.keyboard.press("l")
await heading("Russian").waitFor()
await lists(["Written in Russian"], "a new text goes in the folder in sight")
check(path() === deep, "the way back from a text leads to its folder")
await page.reload({ waitUntil: "load" })
await heading("Russian").waitFor()
await lists(["Written in Russian"], "and is there after a reload")
await page
  .getByRole("navigation", { name: "Folders above" })
  .getByRole("link", { name: "Novels" })
  .click()
await heading("Novels").waitFor()
await page.getByRole("link", { name: "Reader" }).click()
await heading("Library").waitFor()
check(path() === "/app/", "the way above and the logo lead up")

// Selecting: by the box, by a range, by the keys.
await line("Beta").hover()
await line("Beta").getByRole("checkbox").click()
await bar.waitFor()
await line("Epsilon")
  .getByRole("checkbox")
  .click({ modifiers: ["Shift"] })
check(
  (await bar.getByText("4 selected").count()) === 1,
  "a press with Shift selects everything between"
)
await line("Gamma").getByRole("link").click()
check(
  (await bar.getByText("3 selected").count()) === 1 && path() === "/app/",
  "while selecting, a press on a line selects and opens nothing"
)
await shot("library-selected")
await page.keyboard.press("m")
await dialog.getByText("Move to").waitFor()
await shot("library-move")
await dialog.getByRole("button", { name: "Articles" }).click()
await dialog.waitFor({ state: "hidden" })
await lists(
  ["Articles", "Novels", "Alpha", "Gamma", "Zeta"],
  "the selected texts are moved together"
)
check((await bar.count()) === 0, "and nothing is selected afterwards")
await line("Articles").getByText("3 items").waitFor()

// Escape ends the selecting, and does not leave the library.
await page.keyboard.press("x")
await bar.getByText("0 selected").waitFor()
await page.keyboard.press(`${mod}+a`)
await bar.getByText("5 selected").waitFor()
await page.keyboard.press("Escape")
await bar.waitFor({ state: "detached" })
check(path() === "/app/", "X, the key for all and Escape select and end it")

// Moving to a folder made on the way; a folder is not moved into itself.
await ask(page, "Novels", "Move")
check(
  (await dialog.getByRole("button", { name: "Novels" }).isDisabled()) &&
    (await dialog.getByRole("button", { name: "Russian" }).isDisabled()) &&
    (await dialog.getByRole("button", { name: "Library" }).isDisabled()) &&
    (await dialog.getByRole("button", { name: "Articles" }).isEnabled()),
  "a folder is offered every place but its own and those in it"
)
await dialog.getByRole("button", { name: "New folder" }).click()
await dialog.getByLabel("Name of the folder").fill("Books")
await page.keyboard.press("Enter")
await lists(
  ["Articles", "Books", "Alpha", "Gamma", "Zeta"],
  "a folder is moved to one made on the way"
)

// A search looks in the folders too, and says where it found a thing.
await page.getByLabel("Search the library").fill("rus")
await lists(["Russian", "Written in Russian"], "a search looks in the folders")
check(
  (await line("Written in Russian")
    .getByText("Books / Novels / Russian")
    .count()) === 1,
  "and says which folder a text is in"
)
await shot("library-search")
await page.getByLabel("Search the library").fill("")

// Dragging a line onto a folder, and several together onto the way above.
await line("Alpha").getByRole("link").dragTo(line("Articles"))
await lists(
  ["Articles", "Books", "Gamma", "Zeta"],
  "a line is dragged onto a folder"
)
await line("Articles").getByRole("link").click()
await heading("Articles").waitFor()
await lists(["Alpha", "Beta", "Delta", "Epsilon"], "and is in it")
await line("Alpha").hover()
await line("Alpha").getByRole("checkbox").click()
await line("Beta").getByRole("checkbox").click()
await line("Alpha")
  .getByRole("link")
  .dragTo(
    page
      .getByRole("navigation", { name: "Folders above" })
      .getByRole("link", { name: "Library" })
  )
await lists(["Delta", "Epsilon"], "selected lines are dragged up together")

// Removing: several at once, then a folder with all that is in it, among it
// the text open in the reader.
await page.keyboard.press(`${mod}+a`)
await page.keyboard.press("Backspace")
await dialog.getByText("Remove 2 items?").waitFor()
await dialog.getByRole("button", { name: "Keep" }).click()
await dialog.waitFor({ state: "hidden" })
check(
  (await bar.getByText("2 selected").count()) === 1,
  "a removal thought better of leaves things as they were"
)
await page.keyboard.press("Delete")
await dialog.getByRole("button", { name: "Remove", exact: true }).click()
await page.getByText("Books, documents, web pages").waitFor()
check(true, "the selected texts are removed together")
await page.getByRole("link", { name: "Reader" }).click()
await page.getByLabel("Search the library").waitFor({ state: "detached" })
await line("Books").getByRole("link").click()
await line("Novels").getByRole("link").click()
await line("Russian").getByRole("link").click()
await line("Written in Russian").getByRole("link").click()
await page.getByLabel("Text", { exact: true }).waitFor()
await page.keyboard.press("l")
await heading("Russian").waitFor()
await page.getByRole("link", { name: "Reader" }).click()
await ask(page, "Books", "Remove")
check(
  (await dialog.getByText("Books, and 1 text in it").count()) === 1,
  "a folder's removal says what goes with it"
)
await shot("library-remove")
await dialog.getByRole("button", { name: "Keep" }).click()
await dialog.waitFor({ state: "hidden" })
await remove(page, "Books")
await lists(
  ["Articles", "Alpha", "Beta", "Gamma", "Zeta"],
  "a folder is removed"
)
const left = await page.evaluate(
  () =>
    new Promise((resolve) => {
      const request = indexedDB.open("reader")
      request.onsuccess = () => {
        const db = request.result
        const transaction = db.transaction(["entries", "bodies", "folders"])
        const counts = ["entries", "bodies", "folders"].map((name) =>
          transaction.objectStore(name).count()
        )
        transaction.oncomplete = () => {
          resolve(counts.map((count) => count.result))
          db.close()
        }
      }
    })
)
check(
  left.join() === "4,4,1" &&
    (await page.locator("header").getByText("Written in Russian").count()) ===
      0,
  `with everything in it, the open text too (${left.join(", ")})`
)
// An address of a folder that is gone leads to the library.
await page.goto(base + deep, { waitUntil: "load" })
await heading("Library").waitFor()
await page.waitForFunction(() => location.pathname === "/app/")
check(true, "the address of a folder that is gone leads to the library")
// A folder is removed from inside it.
await line("Articles").getByRole("link").click()
await heading("Articles").waitFor()
await page.getByRole("button", { name: "Remove Articles" }).click()
await dialog.getByRole("button", { name: "Remove", exact: true }).click()
await heading("Library").waitFor()
await lists(
  ["Alpha", "Beta", "Gamma", "Zeta"],
  "a folder is removed from inside it"
)

// Asked not to be asked again, but only by a removal that goes ahead, the
// library removes at once, until the settings say otherwise.
const never = dialog.getByRole("checkbox", { name: "Don’t ask again" })
await ask(page, "Zeta", "Remove")
// The focus comes a moment after the question.
await page.waitForFunction(
  () => document.activeElement?.textContent === "Keep",
  null,
  { timeout: 5000 }
)
check(true, "Keep has the focus when a removal is asked about")
await never.click()
await shot("library-never")
await dialog.getByRole("button", { name: "Keep" }).click()
await dialog.waitFor({ state: "hidden" })
await ask(page, "Zeta", "Remove")
check(!(await never.isChecked()), "Keep leaves the question as it was")
await never.click()
await dialog.getByRole("button", { name: "Remove", exact: true }).click()
await dialog.waitFor({ state: "hidden" })
await lists(["Alpha", "Beta", "Gamma"], "a text is removed with the question")
await ask(page, "Gamma", "Remove")
await lists(["Alpha", "Beta"], "and the next without it")
check((await dialog.count()) === 0, "no question is shown any more")
await page.keyboard.press("s")
const asks = page.getByRole("switch", { name: "Ask before removing" })
check(!(await asks.isChecked()), "the settings say so")
await asks.click()
await page.getByRole("link", { name: "Reader", exact: true }).click()
await ask(page, "Beta", "Remove")
await dialog.getByText("Remove this text?").waitFor()
check(true, "and bring the question back")
await dialog.getByRole("button", { name: "Keep" }).click()
await dialog.waitFor({ state: "hidden" })

// A line's actions are in sight where there is room, and in a menu on a
// phone.
check(
  (await line("Alpha")
    .getByRole("button")
    .evaluateAll((all) =>
      all.map((each) => each.getAttribute("aria-label")).join()
    )) === "Select Alpha,Move Alpha,Remove Alpha",
  "the actions of a line are in sight"
)
const size = page.viewportSize()
await page.setViewportSize({ width: 390, height: 844 })
await line("Alpha").getByRole("button", { name: "Actions for Alpha" }).click()
await page.getByRole("menuitem", { name: "Move", exact: true }).click()
await dialog.getByText("Move to").waitFor()
check(
  await line("Alpha")
    .getByRole("button", { name: "Move Alpha", includeHidden: true })
    .isHidden(),
  "and in a menu on a phone"
)
await page.keyboard.press("Escape")
await dialog.waitFor({ state: "hidden" })
await page.setViewportSize(size)

// The plus over a text adds a text or a file.
await line("Alpha").getByRole("link").click()
await page.getByLabel("Text", { exact: true }).waitFor()
await page.getByRole("button", { name: "Add", exact: true }).click()
await page.getByRole("menuitem", { name: /^Open files/ }).waitFor()
await shot("add")
await page.getByRole("menuitem", { name: /^New text/ }).click()
await page.getByLabel("Text to read aloud").waitFor()
check(path() === "/app/new", "the plus adds a text or a file")
const chooser = page.waitForEvent("filechooser")
await page.keyboard.press("Escape")
await page.evaluate(() => document.activeElement?.blur())
await page.keyboard.press("o")
check((await chooser) !== null, "O opens a file from the text too")

// Several files at once are added to the folder in sight, in their order, and
// the ones that cannot be opened are named; dropped on a folder, they go in it.
await page.goto(`${base}/app/`, { waitUntil: "load" })
await heading("Library").waitFor()
await newFolder("Files")
await line("Files").getByRole("link").click()
await heading("Files").waitFor()
await page
  .locator('input[type="file"]')
  .setInputFiles(
    ["lamp.docx", "broken.pdf", "paper.pdf", "book.pdf", "lamp-1252.txt"].map(
      (name) => join(files, name)
    )
  )
await page.getByText(/^Adding \d of 5$/).waitFor()
await shot("adding")
await page.getByText(/^Adding/).waitFor({ state: "detached", timeout: 60_000 })
const added = await names()
check(
  added.length === 4 &&
    added[1] === PAPER.title &&
    /^\/app\/folder\/\d+$/.test(path()),
  `several files are added to the folder in sight, in their order (${added.join(", ")})`
)
const problems = await page.getByRole("alert").innerText()
check(
  problems.startsWith("broken.pdf: ") && !problems.includes("\n"),
  `a file that cannot be opened is named (${problems})`
)
await shot("added")
await page.getByRole("link", { name: "Reader" }).click()
await heading("Library").waitFor()
const before = await names()
await page.evaluate(() => {
  const data = new DataTransfer()
  for (const word of ["One", "Two"]) {
    data.items.add(new File([`${word}\n\nDropped.`], `${word}.txt`))
  }
  const row = [...document.querySelectorAll('ul[aria-label="Texts"] li')].find(
    (each) => each.textContent.startsWith("Files")
  )
  for (const type of ["dragover", "drop"]) {
    row.dispatchEvent(
      new DragEvent(type, {
        dataTransfer: data,
        bubbles: true,
        cancelable: true,
      })
    )
  }
})
await line("Files").getByText("6 items").waitFor()
check(
  path() === "/app/" && (await names()).length === before.length,
  "files dropped on a folder go in it"
)

for (const error of errors.filter((e) => !/\[W:onnxruntime/.test(e))) {
  fail(`error: ${error.slice(0, 300)}`)
}
await context.close()
own?.close()
