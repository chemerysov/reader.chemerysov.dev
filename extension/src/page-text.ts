// The page in the browser as it is read aloud: the text of its article, with
// where each run of it is on the page, so that what is heard can be lit up
// where it stands. What is left out is what the importers leave out of a
// saved page (`src/import/html.ts`), and what the page itself does not show.

import {
  CHROME,
  CHROME_NAMES,
  CHROME_ROLES,
  LINKED,
  NOTE_MARK,
  SKIPPED,
  UNSEEN_NAMES,
} from "@/import/not-read"
import { rangeOf, type Run } from "@/lib/runs"
import { sentencesOf } from "@/lib/segments"
import { afterCell, afterName, isHeaded, SAID } from "@/lib/tables"

export type PageText = {
  /** What is read, a line for each block of the page. */
  spoken: string
  runs: Run[]
  /** What holds the text on the page. */
  root: HTMLElement
}

// Never read on a page in the browser, beside what no page is read of.
const NEVER = new Set([
  ...SKIPPED,
  "hr",
  "img",
  "link",
  "math",
  "meta",
  "meter",
  "picture",
  "progress",
  "svg",
])

// A table with any of these in a cell lays the page out, or holds more than
// cells of words: it is read as the blocks it holds.
const BLOCKS = "table, p, div, ul, ol, dl, h1, h2, h3, h4, h5, h6, pre"

const lengths = new WeakMap<Element, number>()

/** How much text an element holds, without the space in it. */
function length(element: Element): number {
  let known = lengths.get(element)
  if (known === undefined) {
    known = (element.textContent ?? "").replace(/\s+/g, "").length
    lengths.set(element, known)
  }
  return known
}

const namesOf = (element: Element, split: RegExp) =>
  `${element.getAttribute("class") ?? ""} ${element.id}`
    .toLowerCase()
    .split(split)

/** What the page keeps out of sight. */
function unseen(element: HTMLElement, style: CSSStyleDeclaration): boolean {
  if (
    element.hidden ||
    element.getAttribute("aria-hidden") === "true" ||
    style.display === "none" ||
    style.visibility !== "visible" ||
    // Under something closed, as the text of a closed `details` is. What
    // has no box of its own, only its children's, is not asked.
    (style.display !== "contents" && !element.checkVisibility())
  ) {
    return true
  }
  if (namesOf(element, /\s+/).some((name) => UNSEEN_NAMES.has(name))) {
    return true
  }
  if (style.position !== "absolute" && style.position !== "fixed") {
    return false
  }
  // Cut down to nothing, or set off the page, for screen readers alone.
  const box = element.getBoundingClientRect()
  return (
    (box.width <= 1 && box.height <= 1) ||
    box.right + window.scrollX <= 0 ||
    box.bottom + window.scrollY <= 0
  )
}

/** The mark of a note, which is not read. */
function isNoteMark(element: HTMLElement): boolean {
  const role = element.getAttribute("role")
  if (role === "doc-noteref") {
    return true
  }
  return (
    element.localName === "sup" &&
    NOTE_MARK.test((element.textContent ?? "").trim()) &&
    (element.closest("a") !== null || element.querySelector("a") !== null)
  )
}

/** The number of a line of verse or of code, set beside it. */
const isLineNumber = (element: HTMLElement) =>
  /line-?num|lineno/i.test(element.getAttribute("class") ?? "") &&
  /^\s*\d{1,5}\s*$/.test(element.textContent ?? "")

/**
 * What stands around the article: the site's menus and the like. `named`
 * leaves it at what the page itself says is so.
 */
function isChrome(element: HTMLElement, whole: number, named: boolean) {
  const tag = element.localName
  if (
    CHROME.has(tag) ||
    CHROME_ROLES.has((element.getAttribute("role") ?? "").toLowerCase())
  ) {
    return true
  }
  if (named) {
    return false
  }
  // The site's own header, which holds its menu.
  if (
    tag === "header" &&
    element.querySelector("nav") !== null &&
    element.closest("article, main") === null
  ) {
    return true
  }
  if (LINKED.has(tag)) {
    const links = element.getElementsByTagName("a")
    if (links.length > 5) {
      let linked = 0
      for (const link of links) {
        linked += length(link)
      }
      if (linked > length(element) * 0.75) {
        return true
      }
    }
  }
  // A large part of the page is its text, whatever it is called.
  return (
    namesOf(element, /[^a-z0-9]+/).some((name) => CHROME_NAMES.has(name)) &&
    length(element) < whole * 0.3
  )
}

/** The part of the page that is its text, where the page marks one. */
function articleOf(body: HTMLElement): HTMLElement {
  const main = [
    ...body.querySelectorAll<HTMLElement>("main, [role='main']"),
  ].find((element) => !unseen(element, getComputedStyle(element)))
  const within = main !== undefined && length(main) > 200 ? main : body
  // Not an article inside another, as a comment under a post is.
  const articles = [...within.querySelectorAll<HTMLElement>("article")].filter(
    (article) => {
      const outer = article.parentElement?.closest("article") ?? null
      return outer === null || !within.contains(outer)
    }
  )
  const [only] = articles
  return articles.length === 1 &&
    only !== undefined &&
    length(only) > 200 &&
    length(only) >= length(within) * 0.4
    ? only
    : within
}

const plain = (cell: HTMLElement) => cell.innerText.replace(/\s+/g, " ").trim()

class Walk {
  text = ""
  runs: Run[] = []
  #whole: number
  #named: boolean

  /** `named` leaves out, of what stands around the text, only what the
   * page itself calls a menu, a footer or the like. */
  constructor(whole: number, named: boolean) {
    this.#whole = whole
    this.#named = named
  }

  /** Ends the line, so that what follows is a sentence of its own. */
  line() {
    if (this.text !== "" && !this.text.endsWith("\n")) {
      this.text += "\n"
    }
  }

  /** Sets what comes next apart from what was said, within a line. */
  gap() {
    if (this.text !== "" && !/\s$/.test(this.text)) {
      this.text += " "
    }
  }

  /** Says words that have no place on the page. */
  say(value: string) {
    this.text += value
  }

  /** A run of the page's text: every letter of it at its place in a node. */
  run(node: Text, keeps: boolean) {
    // Where the page folds space into one, a line end in the source is a
    // space; the letters keep their places.
    const value = keeps ? node.data : node.data.replace(/[\t\n\r\f]/g, " ")
    if (value.trim() === "") {
      if (keeps && value.includes("\n")) {
        this.line()
      } else {
        this.gap()
      }
      return
    }
    this.runs.push({ node, at: this.text.length })
    this.text += value
  }

  children(element: HTMLElement, keeps: boolean) {
    for (const child of element.childNodes) {
      if (child instanceof Text) {
        this.run(child, keeps)
      } else if (child instanceof HTMLElement) {
        this.element(child)
      }
    }
  }

  element(element: HTMLElement) {
    const tag = element.localName
    if (tag === "br") {
      this.line()
      return
    }
    if (NEVER.has(tag) || element.getAttribute("role") === "button") {
      return
    }
    const style = getComputedStyle(element)
    if (
      unseen(element, style) ||
      // What stays in the window as the page scrolls lies over the text.
      style.position === "fixed" ||
      isNoteMark(element) ||
      isLineNumber(element) ||
      isChrome(element, this.#whole, this.#named)
    ) {
      return
    }
    const keeps = /^(?:pre|break-spaces)/.test(style.whiteSpace)
    const { display } = style
    if (element instanceof HTMLTableElement && this.table(element, keeps)) {
      return
    }
    const inline =
      display.startsWith("inline") ||
      display === "contents" ||
      display.startsWith("ruby")
    if (!inline) {
      this.line()
    }
    this.children(element, keeps)
    if (!inline) {
      this.line()
    }
  }

  /**
   * A table of words and figures, read row by row, each cell after the name
   * of its column where the first row names them (`src/lib/tables.ts`).
   * Returns false for a table that is read as the blocks it holds.
   */
  table(table: HTMLTableElement, keeps: boolean): boolean {
    const rows = [...table.rows]
    if (rows.length === 0 || table.querySelector(BLOCKS) !== null) {
      return false
    }
    const texts = rows.map((row) => [...row.cells].map(plain))
    const [first] = rows
    const heads =
      first !== undefined &&
      rows.length > 1 &&
      first.cells.length > 2 &&
      [...first.cells].every((cell) => cell.localName === "th")
    const names = heads || isHeaded(texts) ? (texts[0] ?? []) : null
    const columns = Math.max(...texts.map((row) => row.length))
    this.line()
    if (table.caption !== null) {
      this.element(table.caption)
    }
    for (const [index, row] of rows.entries()) {
      // A row that names the columns is said with each cell under it.
      if (index === 0 && names !== null) {
        continue
      }
      const said = texts[index] ?? []
      const last = said.findLastIndex((text) => text !== "")
      this.line()
      for (const [column, cell] of [...row.cells].entries()) {
        const text = said[column] ?? ""
        const style = getComputedStyle(cell)
        if (text === "" || unseen(cell, style)) {
          continue
        }
        const name = names?.[column] ?? ""
        this.gap()
        if (SAID.test(name)) {
          this.say(`${name}${afterName(name)} `)
        }
        this.children(cell, keeps)
        this.say(
          afterCell(text, {
            last: column === last,
            named: names !== null,
            columns,
          })
        )
      }
    }
    this.line()
    return true
  }
}

/** The page's text as it is read, found anew each time a reading starts. */
export function readPage(): PageText {
  const root = articleOf(document.body)
  const keeps = /^(?:pre|break-spaces)/.test(getComputedStyle(root).whiteSpace)
  let walk = new Walk(length(root), false)
  walk.children(root, keeps)
  // A page that is a list of links, as a front page is, has no article
  // around which the links would stand: it is read as it is.
  if (walk.runs.length === 0) {
    walk = new Walk(length(root), true)
    walk.children(root, keeps)
  }
  return { spoken: walk.text, runs: walk.runs, root }
}

// How far past the first run in sight a sentence that starts in sight is
// looked for, in letters.
const LOOKED = 4000

/**
 * Where the first sentence starts that starts in sight, below `top` in the
 * window: where a reading of the page begins. A page at its top is read from
 * its start.
 */
export function firstInSight(page: PageText, top: number): number {
  const range = new Range()
  const first = page.runs.find((run) => {
    range.selectNodeContents(run.node)
    return range.getBoundingClientRect().bottom > top
  })
  if (first === undefined) {
    return 0
  }
  // From the start of its line, since a sentence is found whole.
  const from = page.spoken.lastIndexOf("\n", first.at - 1) + 1
  const sentences = sentencesOf(
    page.spoken,
    from,
    Math.min(page.spoken.length, first.at + LOOKED)
  )
  const starts = sentences.find((sentence) => {
    if (sentence.start < first.at) {
      return false
    }
    const letter = rangeOf(page.runs, sentence.start, sentence.start + 1)
    return letter !== null && letter.getBoundingClientRect().bottom > top
  })
  return starts?.start ?? first.at
}

/** How much of the top of the window a header covers that stays there. */
export function covered(): number {
  let bottom = 0
  for (const element of document.elementsFromPoint(window.innerWidth / 2, 1)) {
    const { position } = getComputedStyle(element)
    if (position === "fixed" || position === "sticky") {
      const box = element.getBoundingClientRect()
      if (box.top <= 1 && box.bottom < window.innerHeight / 3) {
        bottom = Math.max(bottom, box.bottom)
      }
    }
  }
  return bottom
}

/** What scrolls the page's text: a part of the page, or the page itself. */
export function scrollerOf(root: HTMLElement): HTMLElement {
  for (
    let element: HTMLElement | null = root;
    element !== null && element !== document.documentElement;
    element = element.parentElement
  ) {
    const { overflowY } = getComputedStyle(element)
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      element.scrollHeight > element.clientHeight + 1 &&
      element !== document.scrollingElement
    ) {
      return element
    }
  }
  const page = document.scrollingElement
  return page instanceof HTMLElement ? page : document.documentElement
}
