import { isValidElement, type ReactElement } from "react"
import { describe, expect, test } from "vitest"

import { toDocument } from "./document"

type Element = ReactElement<Record<string, unknown>>

// Every element in the rendered content, depth first.
function elements(content: unknown): Element[] {
  if (Array.isArray(content)) {
    return content.flatMap((child: unknown) => elements(child))
  }
  if (
    content === null ||
    typeof content !== "object" ||
    !isValidElement<Record<string, unknown>>(content)
  ) {
    return []
  }
  return [content, ...elements(content.props["children"])]
}

function spoken(text: string) {
  const document = toDocument(text)
  // Each run is shown where the spoken text says it is, and between them
  // there is only the break before a line, or the end of a table's cell and
  // the name of the next one's column.
  let end = 0
  for (const element of elements(document.content)) {
    const at = element.props["data-at"]
    const shown = element.props["children"]
    if (typeof at === "number" && typeof shown === "string") {
      expect(document.spoken.slice(at, at + shown.length)).toBe(shown)
      expect(at).toBeGreaterThanOrEqual(end)
      expect(document.spoken.slice(end, at)).toMatch(
        /^[.:;,]?[\n ]?(?:[^\n]*: )?$/
      )
      end = at + shown.length
    }
  }
  // After the last run, only the end of a table's last cell.
  expect(document.spoken.slice(end)).toMatch(/^[.]?$/)
  return document
}

describe("toDocument", () => {
  test("leaves plain text as it is", () => {
    for (const text of [
      "One sentence. Another,\nwrapped onto a second line.",
      "Visit https://example.com or www.example.org today.",
      "2024. That was the year it began.",
      "    An indented line, and <b>tags</b> typed as text.",
    ]) {
      expect(spoken(text)).toMatchObject({ markdown: false, spoken: text })
    }
  })

  test("reads headings, paragraphs and lists as lines", () => {
    expect(
      spoken("# Title\n\nSome **bold** and _slanted_ text.\n\n- one\n- two")
    ).toMatchObject({
      markdown: true,
      spoken: "Title\nSome bold and slanted text.\none\ntwo",
    })
  })

  test("reads two columns of a table as a name and what is said of it", () => {
    expect(
      spoken("| Name | Age |\n|---|---:|\n| Ada | 36 |\n| Alan | 41 |").spoken
    ).toBe("Name: Age.\nAda: 36.\nAlan: 41.")
  })

  test("reads the cells of a table after the names of their columns", () => {
    const table =
      "| Market | People, m | Spending |\n|---|---:|---:|\n| Germany | 83.5 | 33.1 |\n| Malta | | 21.6 |"
    expect(spoken(table).spoken).toBe(
      "Market: Germany; People, m: 83.5; Spending: 33.1.\nMarket: Malta; Spending: 21.6."
    )
    // The names are shown, and not read by themselves.
    expect(JSON.stringify(toDocument(table).content)).toContain("People, m")
  })

  test("reads a first row that is one of the rows as a row", () => {
    expect(
      spoken("| Oak | 12 | 30 |\n|---|---|---|\n| Elm | 9 | 22 |").spoken
    ).toBe("Oak, 12, 30.\nElm, 9, 22.")
  })

  test("reads code, quotes and line breaks as written", () => {
    expect(
      spoken("> Quoted\n\n```js\nconst x = 1\nx + 1\n```\n\na `b` c  \nd")
        .spoken
    ).toBe("Quoted\nconst x = 1\nx + 1\na b c\nd")
  })

  test("reads the words of links and pictures, not their addresses", () => {
    const document = spoken(
      "[a site](https://example.com), [a script](javascript:alert(1)) and ![a cat](cat.png)[^1].\n\n[^1]: A note."
    )
    expect(document.spoken).toBe("a site, a script and a cat 1.\nA note.")
    const links = elements(document.content).filter(
      (element) => element.type === "a"
    )
    expect(links.map((element) => element.props["href"])).toEqual([
      "https://example.com/",
    ])
    expect(
      elements(document.content).some((element) => element.type === "img")
    ).toBe(false)
  })

  test("shows a picture that came with the text, and reads what describes it", () => {
    const document = spoken(
      "![](picture:1.jpg#600x400)\n\n# A book\n\nWords, ![a sign](picture:2.png#20x20) and more.\n\n![The map of the coast](picture:3.jpg#1200x911)"
    )
    expect(document.spoken).toBe(
      "A book\nWords, a sign and more.\nThe map of the coast"
    )
    const pictures = elements(document.content)
      .map((element) => element.props)
      .filter((props) => typeof props["name"] === "string")
    expect(
      pictures.map(({ name, width, height, among }) => [
        name,
        width,
        height,
        among,
      ])
    ).toEqual([
      ["1.jpg", 600, 400, false],
      ["2.png", 20, 20, true],
      ["3.jpg", 1200, 911, false],
    ])
    // Never an element that would ask a server for a picture.
    expect(
      elements(document.content).some((element) => element.type === "img")
    ).toBe(false)
  })

  test("follows links defined elsewhere", () => {
    const document = spoken("See [the docs][d].\n\n[d]: https://example.com")
    expect(document.spoken).toBe("See the docs.")
    expect(
      elements(document.content).find((element) => element.type === "a")?.props[
        "href"
      ]
    ).toBe("https://example.com/")
  })
})
