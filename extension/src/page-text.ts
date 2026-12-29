// The page in the browser as it is read aloud: the text of its article, with
// where each run of it is on the page, so that what is heard can be lit up
// where it stands. All that the page says is read, also what stands around
// its article and what opens under the pointer, but for what the reader has
// switched off, what lies over the page, and what is there for no reader.

import {
  CHROME,
  CHROME_NAMES,
  CHROME_ROLES,
  EMPTY_ALT,
  FOREIGN_NAMES,
  LINKED,
  NOTE_MARK,
  SKIPPED,
  UNSEEN_NAMES,
} from "@/import/not-read"
import { rangeOf, type Run } from "@/lib/runs"
import { sentencesOf, type Span } from "@/lib/segments"
import type { Settings } from "@/lib/settings-defaults"
import { sorted } from "@/lib/sorted"
import { afterCell, afterName, isHeaded, SAID } from "@/lib/tables"

import { type Fold, Folds } from "./folded"
import { isCopy, isDeck, isShown, isSlide, type Slide } from "./slides"

/** What of a page is read beside its running text. */
export type PageReads = Pick<
  Settings,
  | "readAround"
  | "readButtons"
  | "readCaptions"
  | "readCharts"
  | "readFootnotes"
  | "readFormulas"
  | "readHidden"
  | "readMarks"
  | "readPictures"
  | "readReferences"
  | "readTables"
>

export type PageText = {
  /** What is read, a line for each block of the page. */
  spoken: string
  runs: Run[]
  /** What holds the text on the page. */
  root: HTMLElement
  /** The page's article, where a reading starts and by which it scrolls. */
  article: HTMLElement
  /** What of the text stands around the article, as menus do. */
  around: Span[]
  /** What of it is folded away until it is read. */
  folds: Fold[]
  /** The slides it holds, shown or not. */
  slides: Slide[]
}

// Never read on a page in the browser, beside what no page is read of.
const NEVER = new Set([...SKIPPED, "hr", "link", "meta", "meter", "progress"])

// A table with any of these in a cell lays the page out, or holds more than
// cells of words: it is read as the blocks it holds.
const BLOCKS = "table, p, div, ul, ol, dl, h1, h2, h3, h4, h5, h6, pre"

// What a site names its notes and its list of sources.
const NOTES = new Set(["endnotes", "footnote", "footnotes"])
const SOURCES = new Set(["bibliography", "references", "reflist"])
// Where a page writes the words of a note it opens with a script.
const TIPS = [
  "data-tooltip",
  "data-tip",
  "data-tippy-content",
  "data-bs-title",
  "data-original-title",
]
// The formula a page sets by itself, kept beside it for screen readers.
const FORMULA = /katex-mathml|mwe-math|MathJax_Assistive|mjx-assistive/i
const CLOSED = /[.!?:;…。！？]["”’»)\]]*\s*$/
// A picture smaller than this, in pixels, is a sign.
const SIGN = 40

const lengths = new WeakMap<Element, number>()

const lettersOf = (element: Element) =>
  (element.textContent ?? "").replace(/\s+/g, "").length

/** How much text an element holds, without the space and the code in it. */
function length(element: Element): number {
  let known = lengths.get(element)
  if (known === undefined) {
    known = lettersOf(element)
    for (const code of element.querySelectorAll("script, style")) {
      known -= lettersOf(code)
    }
    lengths.set(element, known)
  }
  return known
}

const namesOf = (element: Element, split: RegExp) =>
  `${element.getAttribute("class") ?? ""} ${element.id}`
    .toLowerCase()
    .split(split)

/** What is meant for no reader, or for screen readers alone. */
const isUnsaid = (element: HTMLElement) =>
  element.getAttribute("aria-hidden") === "true" ||
  namesOf(element, /\s+/).some((name) => UNSEEN_NAMES.has(name))

/** What the page does not show for now. */
const isShut = (element: HTMLElement, style: CSSStyleDeclaration): boolean =>
  // Or "until-found".
  element.hidden !== false ||
  style.display === "none" ||
  style.visibility !== "visible" ||
  // Under something closed, as the text of a closed `details` is. What has
  // no box of its own, only its children's, is not asked.
  (style.display !== "contents" && !element.checkVisibility())

/** What the page keeps out of sight. */
function unseen(element: HTMLElement, style: CSSStyleDeclaration): boolean {
  if (isUnsaid(element) || isShut(element, style)) {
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

const isNamed = (element: HTMLElement, names: Set<string>, whole: number) =>
  namesOf(element, /[^a-z0-9]+/).some((name) => names.has(name)) &&
  // A large part of the page is its text, whatever it is called.
  length(element) < whole * 0.3

/** The page's notes, or its list of sources. */
function apart(element: HTMLElement): keyof PageReads | null {
  const role = element.getAttribute("role")
  const names = namesOf(element, /\s+/)
  if (
    role === "doc-footnote" ||
    role === "doc-endnotes" ||
    names.some((name) => NOTES.has(name))
  ) {
    return "readFootnotes"
  }
  return role === "doc-bibliography" || names.some((name) => SOURCES.has(name))
    ? "readReferences"
    : null
}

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
  return isNamed(element, CHROME_NAMES, whole)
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

/** What a chart says of a label: 49.4%, £19. */
const isFigure = (words: string) => /^[^\p{L}\d]{0,3}\d/u.test(words)

/** The signs of a formula, one after another. */
function signsOf(math: Element): string {
  const signs: string[] = []
  const walk = (element: Element) => {
    // How the formula is written in another notation.
    if (element.localName.startsWith("annotation")) {
      return
    }
    if (element.childElementCount === 0) {
      signs.push((element.textContent ?? "").trim())
      return
    }
    for (const child of element.children) {
      walk(child)
    }
  }
  walk(math)
  // Signs that are not drawn, such as the one between a function and what it
  // is of.
  return signs.filter((sign) => /[^\s\u2061-\u2064]/.test(sign)).join(" ")
}

class Walk {
  text = ""
  runs: Run[] = []
  around: Span[] = []
  folds: Fold[] = []
  slides: Slide[] = []
  #reads: PageReads
  #whole: number
  #named: boolean
  #folding = new Folds()
  /** Inside something that stands around the article. */
  #outside = false
  /** Inside something folded, whose parts have no box yet. */
  #folded = false
  /** Notes met in the middle of a sentence, read once its block ends. */
  #waiting: (() => void)[] = []

  constructor(whole: number, reads: PageReads, named: boolean) {
    this.#whole = whole
    this.#named = named
    this.#reads = reads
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
      } else if (child instanceof Element) {
        this.drawn(child)
      }
    }
  }

  /** A formula, or a drawing the page describes. */
  drawn(element: Element) {
    if (element.localName === "math") {
      this.formula(element)
      return
    }
    const described = element.getAttribute("aria-label")
    if (described !== null) {
      this.picture(element, described)
    }
    if (element.localName === "svg" && this.#reads.readCharts) {
      this.chart(element)
    }
  }

  /** The words of a chart: a line for each label, with its figures. */
  chart(drawing: Element) {
    const labels = [...drawing.querySelectorAll("text")].flatMap((label) => {
      const box = label.getBoundingClientRect()
      const words = (label.textContent ?? "").trim()
      return words === "" || (!this.#folded && box.width === 0)
        ? []
        : [{ label, box, words }]
    })
    // From the top down, those beside one another from the left.
    const rows: (typeof labels)[] = []
    for (const each of sorted(labels, (a, b) => a.box.top - b.box.top)) {
      const row = rows.at(-1)
      const [first] = row ?? []
      if (
        row !== undefined &&
        first !== undefined &&
        Math.abs(
          first.box.top +
            first.box.height / 2 -
            each.box.top -
            each.box.height / 2
        ) <
          first.box.height * 0.5
      ) {
        row.push(each)
      } else {
        rows.push([each])
      }
    }
    for (const row of rows) {
      const across = sorted(row, (a, b) => a.box.left - b.box.left)
      // The scale of an axis says nothing by itself.
      if (across.length > 2 && across.every(({ words }) => isFigure(words))) {
        continue
      }
      this.line()
      for (const [index, { label, words }] of across.entries()) {
        this.gap()
        const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node instanceof Text) {
            this.run(node, false)
          }
        }
        const next = across[index + 1]
        if (!/[.!?:;,]$/.test(words)) {
          this.say(
            next === undefined
              ? "."
              : index === 0 && isFigure(next.words)
                ? ":"
                : ","
          )
        }
      }
      this.line()
    }
  }

  formula(math: Element) {
    if (!this.#reads.readFormulas) {
      return
    }
    this.gap()
    this.say(signsOf(math))
    this.gap()
  }

  /** Says what a picture shows, where the page does not say it already. */
  picture(element: Element, described: string | null) {
    const words = (described ?? "").replace(/\s+/g, " ").trim()
    const box = element.getBoundingClientRect()
    const beside =
      element.closest("figure, a, li, p, td, div")?.textContent ?? ""
    if (
      !this.#reads.readPictures ||
      EMPTY_ALT.test(words) ||
      beside.replace(/\s+/g, " ").includes(words) ||
      (!this.#folded && (box.width < SIGN || box.height < SIGN))
    ) {
      return
    }
    this.aside(() => this.say(words))
  }

  /**
   * Says what is no part of the sentence around it as a line of its own:
   * here, or where the sentence is still open, after its block.
   */
  aside(say: () => void) {
    const set = () => {
      this.line()
      say()
      this.line()
    }
    if (
      this.text === "" ||
      this.text.endsWith("\n") ||
      CLOSED.test(this.text)
    ) {
      set()
    } else {
      this.#waiting.push(set)
    }
  }

  /** Reads something folded, and keeps where it is. */
  fold(element: HTMLElement, read: () => void) {
    this.aside(() => {
      const start = this.text.length
      const { length: before } = this.runs
      const was = this.#folded
      this.#folded = true
      read()
      this.settle()
      this.#folded = was
      if (this.runs.length > before) {
        this.folds.push({ element, start, end: this.text.length })
      }
    })
  }

  /** Reads a slide, also one the page does not show for now. */
  slide(element: HTMLElement, style: CSSStyleDeclaration) {
    const away = isUnsaid(element) || isShut(element, style)
    if (away && this.#outside) {
      return
    }
    const { length: start } = this.text
    const was = this.#folded
    this.#folded = was || away
    this.shown(element, style)
    this.settle()
    this.#folded = was
    this.slides.push({ element, start, end: this.text.length })
  }

  /** Reads what waited for the end of a block. */
  settle() {
    const waiting = this.#waiting
    this.#waiting = []
    for (const read of waiting) {
      read()
    }
  }

  /** Whether an element of a kind the reader may switch off is left out. */
  #leaves(element: HTMLElement): boolean {
    const reads = this.#reads
    const tag = element.localName
    if ((tag === "figcaption" || tag === "caption") && !reads.readCaptions) {
      return true
    }
    const kind = apart(element)
    return kind !== null && !reads[kind]
  }

  element(element: HTMLElement) {
    const tag = element.localName
    if (tag === "br") {
      this.line()
      return
    }
    if (NEVER.has(tag)) {
      return
    }
    const style = getComputedStyle(element)
    // Lit letters set by a script, whose signs are read from beside them.
    const math = FORMULA.test(`${tag} ${element.getAttribute("class") ?? ""}`)
      ? element.querySelector("math")
      : null
    if (math !== null) {
      this.formula(math)
      return
    }
    if (tag === "img") {
      if (this.#folded ? !isUnsaid(element) : !unseen(element, style)) {
        this.picture(element, element.getAttribute("alt"))
      }
      return
    }
    if (isCopy(element)) {
      return
    }
    if (isSlide(element) && !this.#leaves(element)) {
      this.slide(element, style)
      return
    }
    if (this.#folded) {
      if (isUnsaid(element) || element.hidden || style.display === "none") {
        return
      }
    } else if (unseen(element, style)) {
      if (
        this.#reads.readHidden &&
        !this.#outside &&
        !isUnsaid(element) &&
        isShut(element, style) &&
        this.#folding.has(element) &&
        !isChrome(element, this.#whole, false) &&
        !this.#leaves(element)
      ) {
        this.fold(element, () => this.children(element, false))
      }
      return
    } else if (style.opacity === "0" && this.#folding.underPointer(element)) {
      // Clear, until the pointer is over what it belongs to.
      if (this.#reads.readHidden && !this.#outside) {
        this.fold(element, () => this.children(element, false))
      }
      return
    }
    if (
      // What stays in the window as the page scrolls lies over the text.
      (style.position === "fixed" &&
        // A script holds it there while the page is scrolled past it.
        element.parentElement?.classList.contains("pin-spacer") !== true) ||
      isLineNumber(element) ||
      isNamed(element, FOREIGN_NAMES, this.#whole) ||
      this.#leaves(element)
    ) {
      return
    }
    if (isNoteMark(element)) {
      if (this.#reads.readMarks) {
        this.gap()
        this.children(element, false)
        this.gap()
      }
      return
    }
    const outside =
      !this.#outside && isChrome(element, this.#whole, this.#named)
    if (outside) {
      if (!this.#reads.readAround) {
        return
      }
      const start = this.text.length
      this.#outside = true
      this.shown(element, style)
      this.#outside = false
      this.around.push({ start, end: this.text.length })
      return
    }
    this.shown(element, style)
  }

  /** An element in sight, with what it holds. */
  shown(element: HTMLElement, style: CSSStyleDeclaration) {
    const tag = element.localName
    const keeps = /^(?:pre|break-spaces)/.test(style.whiteSpace)
    const { display } = style
    if (tag === "button" || element.getAttribute("role") === "button") {
      this.button(element, keeps)
      return
    }
    if (element instanceof HTMLDetailsElement && !element.open) {
      this.details(element, keeps)
      return
    }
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
    this.tip(element, tag)
    if (!inline) {
      this.settle()
      this.line()
    }
  }

  /**
   * A button is a line of its own, and one that opens a note is read with
   * the note. One that is a word of the sentence around it is that word.
   */
  button(element: HTMLElement, keeps: boolean) {
    const { nextSibling: next } = element
    if (next instanceof Text && next.data.trim() !== "") {
      this.children(element, keeps)
      this.tip(element, "button")
      return
    }
    const opens = [
      "aria-expanded",
      "aria-describedby",
      "aria-details",
      "popovertarget",
    ].some((name) => element.hasAttribute(name))
    if (this.#reads.readButtons || (this.#reads.readHidden && opens)) {
      this.line()
      this.children(element, keeps)
      this.tip(element, "button")
      this.line()
    }
  }

  /** A closed section: its name, and what it holds. */
  details(element: HTMLDetailsElement, keeps: boolean) {
    this.line()
    const parts = [...element.childNodes]
    const summary = parts.find(
      (part) => part instanceof HTMLElement && part.localName === "summary"
    )
    if (summary instanceof HTMLElement) {
      this.element(summary)
    }
    if (this.#reads.readHidden && !this.#outside) {
      this.fold(element, () => {
        for (const part of parts) {
          if (part instanceof Text) {
            this.run(part, keeps)
          } else if (part instanceof HTMLElement && part !== summary) {
            this.element(part)
          }
        }
      })
    }
    this.line()
  }

  /** The words a page shows over an element that they are written on. */
  tip(element: HTMLElement, tag: string) {
    if (!this.#reads.readHidden || this.#outside) {
      return
    }
    if (tag === "abbr" || tag === "dfn") {
      const full = element.title.trim()
      // Once is enough.
      if (full !== "" && !this.text.includes(full)) {
        this.say(` (${full})`)
      }
      return
    }
    for (const name of TIPS) {
      const words = (element.getAttribute(name) ?? "").trim()
      if (
        /\p{L}/u.test(words) &&
        !words.includes("<") &&
        !(element.textContent ?? "").includes(words)
      ) {
        this.aside(() => this.say(words))
        return
      }
    }
  }

  /**
   * A table of words and figures, read row by row, each cell after the name
   * of its column where the first row names them (`src/lib/tables.ts`).
   * Returns false for a table that is read as the blocks it holds.
   */
  table(table: HTMLTableElement, keeps: boolean): boolean {
    if (!this.#reads.readTables && table.querySelector(BLOCKS) === null) {
      return true
    }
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
        if (
          text === "" ||
          (this.#folded ? isUnsaid(cell) : unseen(cell, style))
        ) {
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
      this.settle()
    }
    this.line()
    return true
  }
}

/** The page's text as it is read, found anew each time a reading starts. */
export function readPage(reads: PageReads): PageText {
  const article = articleOf(document.body)
  const root = reads.readAround ? document.body : article
  const read = (named: boolean): PageText => {
    const walk = new Walk(length(article), reads, named)
    const keeps = /^(?:pre|break-spaces)/.test(
      getComputedStyle(root).whiteSpace
    )
    walk.children(root, keeps)
    walk.settle()
    return {
      spoken: walk.text,
      runs: walk.runs,
      root,
      article,
      around: walk.around,
      folds: walk.folds,
      slides: walk.slides,
    }
  }
  const page = read(false)
  // A page that is a list of links, as a front page is, has no article
  // around which the links would stand: it is read as it is.
  return page.runs.length === 0 ? read(true) : page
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
  const boxOf = (run: Run) => {
    range.selectNodeContents(run.node)
    return range.getBoundingClientRect()
  }
  const away = page.slides.filter(({ element }) => !isShown(element))
  const below = (run: Run) =>
    !away.some(({ start, end }) => run.at >= start && run.at < end) &&
    boxOf(run).bottom > top
  // A page of slides that was turned is read from the slide it shows.
  const [front] = page.slides
  const turned =
    front !== undefined && !isShown(front.element) && isDeck(page.slides)
      ? page.slides.find(({ element }) => isShown(element))
      : undefined
  const onSlide =
    turned === undefined
      ? undefined
      : page.runs.find((run) => run.at >= turned.start && run.at < turned.end)
  // The article's own text, before what stands around it.
  const own = page.runs.find(
    (run) =>
      page.article.contains(run.node) &&
      !page.around.some(({ start, end }) => run.at >= start && run.at < end) &&
      below(run)
  )
  const first =
    onSlide ??
    (own !== undefined &&
    (window.scrollY < 1 || boxOf(own).top < window.innerHeight)
      ? own
      : page.runs.find(below))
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
      // The body's is the window's own, unless the page around it has one.
      (element !== document.body ||
        getComputedStyle(document.documentElement).overflowY !== "visible") &&
      element.scrollHeight > element.clientHeight + 1 &&
      element !== document.scrollingElement
    ) {
      return element
    }
  }
  const page = document.scrollingElement
  return page instanceof HTMLElement ? page : document.documentElement
}
