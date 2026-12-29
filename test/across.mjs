// A table wider than a phone, from the build (pnpm build first): each word
// heard is brought into sight sideways. Nothing it plays is heard.
//   node test/across.mjs         ENGINE=webkit for that
import { serve } from "../tools/serve.mjs"
import { open } from "./voices.mjs"

const WIDTH = 390
const own = await serve()
const { context, page, errors } = await open({
  settings: { voice: { model: "kitten-nano", voice: "eleanor" } },
  options: { viewport: { width: WIDTH, height: 844 }, hasTouch: true },
})
const check = (ok, message) => {
  console.log(`${ok ? "ok " : "FAIL"} ${message}`)
  if (!ok) {
    process.exitCode = 1
  }
}
await page.goto(`${own.url}/app/new`, { waitUntil: "load" })
await page
  .locator('button[data-status]:not([data-status="starting"])')
  .waitFor()
const names = ["Harbour", "Lighthouse", "Breakwater", "Registration", "Keeper"]
const row = (cells) => `| ${cells.join(" | ")} |`
await page
  .getByLabel("Text to read aloud")
  .fill(
    [
      row(names),
      row(names.map(() => "---")),
      row(names.map((name) => `${name}first`)),
      row(names.map((name) => `${name}second`)),
      "",
      "Afterwards.",
    ].join("\n")
  )
await page.getByRole("button", { name: "Read aloud", exact: true }).tap()

/** Whether a word is heard and in sight, once the table has moved. */
const comes = (word) =>
  page
    .waitForFunction(
      ([wanted, width]) => {
        const heard = CSS.highlights?.get("reader-word")?.values().next().value
        const box = heard?.getBoundingClientRect()
        return (
          box !== undefined &&
          heard.cloneContents().textContent.startsWith(wanted) &&
          box.left >= 0 &&
          box.right <= width
        )
      },
      [word, WIDTH],
      { timeout: 20_000 }
    )
    .then(
      () => true,
      () => false
    )
for (const word of ["Harbourfirst", "Keeperfirst", "Harboursecond"]) {
  // oxlint-disable-next-line no-await-in-loop -- As they are read.
  check(await comes(word), `${word} is in sight as it is heard`)
}
check(errors.length === 0, `no errors ${errors.join(" ")}`)
await context.close()
own.close()
