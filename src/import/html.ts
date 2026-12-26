// HTML made into blocks: the pages of a book, a saved web page, and what
// other formats hold as HTML.

import { type Block, Inline, type Style } from "./markdown"
import { labelOf, markOf, noted } from "./notes"
import { fromDataAddress, type Pictures } from "./pictures"
import {
  CHROME,
  CHROME_NAMES,
  CHROME_ROLES,
  EMPTY_ALT,
  LINKED,
  NOTE_MARK,
  SKIPPED,
  UNSEEN_NAMES,
} from "./not-read"
import {
  childrenOf,
  type Element,
  find,
  findAll,
  isElement,
  named,
  type Node,
  parse,
  textOf,
} from "./markup"

export type Converted = {
  blocks: Block[]
  /** For each `id` in the document, the block it is in or before. */
  anchors: Map<string, number>
}

const BOLD = new Set(["b", "strong"])
const ITALIC = new Set(["cite", "dfn", "em", "i", "var"])
const STRUCK = new Set(["del", "s", "strike"])
const CODE = new Set(["code", "kbd", "samp", "tt"])
const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"])

// What a button that opens a note says of itself.
const OPENING = [
  "aria-expanded",
  "aria-describedby",
  "aria-details",
  "popovertarget",
]
// An arrow that leads back from a note to its mark.
const BACK = /^(?:[\s↩↑⏎^]|\uFE0E|\uFE0F)+$/

const NONE: string[] = []

// What a book or a page says an element is.
function typesOf(element: Element): string[] {
  const type = element.attributes["epub:type"]
  const role = element.attributes["role"]
  return type === undefined && role === undefined
    ? NONE
    : `${type ?? ""} ${role ?? ""}`.toLowerCase().split(/\s+/)
}

function unseen(element: Element): boolean {
  const { attributes } = element
  if (
    attributes["class"] === undefined &&
    attributes["style"] === undefined &&
    !("hidden" in attributes) &&
    attributes["aria-hidden"] === undefined
  ) {
    return false
  }
  if (
    "hidden" in attributes ||
    attributes["aria-hidden"] === "true" ||
    /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(
      attributes["style"] ?? ""
    )
  ) {
    return true
  }
  const classes = attributes["class"]
  return (
    classes !== undefined &&
    classes
      .toLowerCase()
      .split(/\s+/)
      .some((name) => UNSEEN_NAMES.has(name))
  )
}

function isNoteMark(
  element: Element,
  types: string[],
  linked: boolean
): boolean {
  if (types.includes("noteref") || types.includes("doc-noteref")) {
    return true
  }
  if (element.name !== "sup") {
    return false
  }
  return (
    NOTE_MARK.test(textOf(element).trim()) &&
    (linked || find(element, named("a")) !== undefined)
  )
}

// The number of a line of verse, set beside it.
function isLineNumber(element: Element): boolean {
  return (
    /line-?num|lineno/i.test(element.attributes["class"] ?? "") &&
    /^\s*\d{1,5}\s*$/.test(textOf(element))
  )
}

const length = (element: Element) => textOf(element).replace(/\s+/g, "").length

function isChrome(element: Element, whole: number): boolean {
  if (
    CHROME.has(element.name) ||
    CHROME_ROLES.has((element.attributes["role"] ?? "").toLowerCase())
  ) {
    return true
  }
  if (LINKED.has(element.name)) {
    const links = findAll(element, named("a"))
    if (links.length > 5) {
      const linked = links.reduce((sum, link) => sum + length(link), 0)
      if (linked > length(element) * 0.75) {
        return true
      }
    }
  }
  const names =
    `${element.attributes["class"] ?? ""} ${element.attributes["id"] ?? ""}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
  // A large part of the page is its text, whatever it is called.
  return (
    names.some((name) => CHROME_NAMES.has(name)) &&
    length(element) < whole * 0.3
  )
}

/** Gives the address of a picture a page names, if the picture is at hand. */
export type Pictured = (src: string) => string | null

class Walk {
  out: Block[] = []
  inline = new Inline()
  anchors = new Map<string, number>()
  #root: Block[]
  /** The text of the whole article, when it is a page of a site. */
  #page: number | null
  // The marks of the notes pointed to so far, by the notes' `id`.
  #marks = new Map<string, string>()
  #pictured: Pictured | null

  constructor(page: number | null, pictured: Pictured | null) {
    this.#root = this.out
    this.#page = page
    this.#pictured = pictured
  }

  // A picture where it stands, or else the words that describe it.
  picture(
    src: string | undefined,
    described: string | undefined,
    style: Style
  ) {
    const words = (described ?? "").trim()
    const address = src === undefined ? null : (this.#pictured?.(src) ?? null)
    if (address !== null) {
      this.inline.picture(address, EMPTY_ALT.test(words) ? "" : words, style)
    } else if (!EMPTY_ALT.test(words)) {
      this.inline.add(words, { ...style, italic: true })
    }
  }

  flush(depth?: number) {
    if (!this.inline.empty) {
      if (depth === undefined) {
        this.out.push({ kind: "paragraph", text: this.inline.write() })
      } else {
        this.out.push({
          kind: "heading",
          depth,
          text: this.inline.write("plain"),
        })
      }
    }
    this.inline = new Inline()
  }

  /** What is under a node, as blocks of their own. */
  within(nodes: Node[], style: Style): Block[] {
    this.flush()
    const outer = this.out
    this.out = []
    this.all(nodes, style)
    this.flush()
    const inner = this.out
    this.out = outer
    return inner
  }

  all(nodes: Node[], style: Style) {
    for (const [index, node] of nodes.entries()) {
      if (isElement(node) && node.name === "button") {
        const next = nodes[index + 1]
        this.button(node, style, typeof next === "string" && /\S/.test(next))
      } else {
        this.node(node, style)
      }
    }
  }

  /**
   * A button is kept where it is a word of the sentence around it, or the
   * name of a note, which is a line of its own.
   */
  button(node: Element, style: Style, amid: boolean) {
    if (amid) {
      this.all(node.children, style)
    } else if (OPENING.some((name) => name in node.attributes)) {
      this.flush()
      this.all(node.children, style)
      this.flush()
    }
  }

  /** The mark of a note, which the note is then set under. */
  mark(node: Element, href: string | null | undefined) {
    const label = labelOf(textOf(node))
    if (label === null) {
      return
    }
    const to = href ?? find(node, named("a"))?.attributes["href"]
    const id = /#(.+)$/.exec(to ?? "")?.[1]
    if (id !== undefined && !this.#marks.has(id)) {
      this.#marks.set(id, label)
    }
    this.inline.add(markOf(label))
  }

  note(node: Element) {
    const id = node.attributes["id"]
    const label =
      id === undefined
        ? undefined
        : (this.#marks.get(id) ?? /(\d{1,4})\D*$/.exec(id)?.[1])
    const blocks = this.within(node.children, {})
    if (blocks.length > 0) {
      this.out.push(noted(label ?? "*", blocks))
    }
  }

  node(node: Node, style: Style) {
    if (typeof node === "string") {
      this.inline.add(node.replace(/\s+/g, " "), style)
      return
    }
    const { name, attributes, children } = node
    const types = typesOf(node)
    if (
      SKIPPED.has(name) ||
      unseen(node) ||
      types.includes("backlink") ||
      types.includes("doc-backlink") ||
      (name === "a" && BACK.test(textOf(node))) ||
      (attributes["class"] !== undefined && isLineNumber(node)) ||
      types.includes("pagebreak") ||
      types.includes("doc-pagebreak")
    ) {
      return
    }
    if (isNoteMark(node, types, style.href !== undefined)) {
      this.mark(node, attributes["href"] ?? style.href)
      return
    }
    if (
      name === "aside" &&
      (types.includes("footnote") || types.includes("doc-footnote"))
    ) {
      this.note(node)
      return
    }
    if (this.#page !== null && isChrome(node, this.#page)) {
      return
    }
    const id =
      attributes["id"] ?? (name === "a" ? attributes["name"] : undefined)
    if (id !== undefined && !this.anchors.has(id)) {
      this.anchors.set(id, this.#root.length)
    }
    if (HEADINGS.has(name)) {
      this.flush()
      this.all(children, {})
      this.flush(Number(name[1]))
      return
    }
    if (BOLD.has(name)) {
      this.all(children, { ...style, bold: true })
    } else if (ITALIC.has(name)) {
      this.all(children, { ...style, italic: true })
    } else if (STRUCK.has(name)) {
      this.all(children, { ...style, strike: true })
    } else if (CODE.has(name)) {
      this.inline.add(textOf(node).replace(/\s+/g, " "), {
        ...style,
        code: true,
      })
    } else {
      this.element(node, style)
    }
  }

  element(node: Element, style: Style) {
    const { name, attributes, children } = node
    switch (name) {
      case "a":
        this.all(children, { ...style, href: attributes["href"] ?? null })
        return
      case "br":
        this.inline.break()
        return
      case "q":
        this.inline.add("“", style)
        this.all(children, style)
        this.inline.add("”", style)
        return
      case "img":
        this.picture(
          attributes["src"] ??
            attributes["data-src"] ??
            // An older Kindle book names a picture by its place among the
            // book's records.
            (attributes["recindex"] === undefined
              ? undefined
              : `recindex:${attributes["recindex"]}`),
          attributes["alt"],
          style
        )
        return
      // A drawing is not shown, but a picture set in one is, as a book's
      // cover often is.
      case "svg":
        for (const image of findAll(node, named("image"))) {
          this.picture(
            image.attributes["xlink:href"] ?? image.attributes["href"],
            undefined,
            style
          )
        }
        return
      case "math": {
        const said = (attributes["alttext"] ?? "").trim()
        if (said !== "") {
          this.inline.add(said, style)
        }
        return
      }
      case "hr":
        this.flush()
        this.out.push({ kind: "rule" })
        return
      case "pre": {
        this.flush()
        const text = textOf(node).replace(/^\n/, "").replace(/\s+$/, "")
        if (text !== "") {
          this.out.push({ kind: "code", text })
        }
        return
      }
      case "blockquote": {
        const blocks = this.within(children, style)
        if (blocks.length > 0) {
          this.out.push({ kind: "quote", blocks })
        }
        return
      }
      case "ul":
      case "ol":
      case "menu": {
        this.flush()
        const items: Block[][] = []
        for (const child of children) {
          // Whatever lies between the items is an item too, but a list
          // there belongs to the item before it.
          const blocks = this.within(
            isElement(child) && child.name === "li" ? child.children : [child],
            style
          )
          const last = items.at(-1)
          if (
            last !== undefined &&
            isElement(child) &&
            (child.name === "ul" || child.name === "ol")
          ) {
            last.push(...blocks)
          } else if (blocks.length > 0) {
            items.push(blocks)
          }
        }
        if (items.length > 0) {
          const start = Number.parseInt(attributes["start"] ?? "1", 10)
          this.out.push({
            kind: "list",
            ordered: name === "ol",
            start: Number.isInteger(start) ? start : 1,
            items,
          })
        }
        return
      }
      case "dt":
        this.flush()
        this.all(children, { ...style, bold: true })
        this.flush()
        return
      case "table":
        this.table(node, style)
        return
      default:
        if (INLINE.has(name)) {
          this.all(children, style)
        } else {
          this.flush()
          this.all(children, style)
          this.flush()
        }
    }
  }

  table(node: Element, style: Style) {
    this.flush()
    const caption = find(node, named("caption"))
    if (caption !== undefined) {
      this.all(caption.children, style)
      this.flush()
    }
    const rows: Block[][][] = []
    // Only its own rows: a table inside a cell is that cell's.
    const gather = (under: Element) => {
      for (const child of childrenOf(under)) {
        if (child.name === "tr") {
          rows.push(
            childrenOf(child)
              .filter(named("td", "th"))
              .map((cell) => this.within(cell.children, style))
          )
        } else if (["thead", "tbody", "tfoot"].includes(child.name)) {
          gather(child)
        }
      }
    }
    gather(node)
    this.out.push(...tabled(rows))
  }
}

/**
 * Rows of cells as a table, when every cell is a line of text and there is
 * more than one column; otherwise the cells one after another, as a table
 * that only lays a page out is read.
 */
export function tabled(rows: Block[][][]): Block[] {
  const filled = rows.filter((row) => row.some((cell) => cell.length > 0))
  const simple = filled.every((row) =>
    row.every(
      (cell) =>
        cell.length === 0 ||
        (cell.length === 1 &&
          (cell[0]!.kind === "paragraph" || cell[0]!.kind === "heading"))
    )
  )
  const width = Math.max(0, ...filled.map((row) => row.length))
  if (!simple || width < 2 || filled.length < 2) {
    return filled.flat(2)
  }
  return [
    {
      kind: "table",
      rows: filled.map((row, index) =>
        row.map((cell) => {
          const [only] = cell
          const text =
            only?.kind === "paragraph" || only?.kind === "heading"
              ? only.text
              : ""
          // The head of a table is set apart already.
          return index === 0 ? text.replace(/^\*\*([^*]+)\*\*$/, "$1") : text
        })
      ),
    },
  ]
}

// Elements that stay within a line.
const INLINE = new Set([
  "abbr",
  "acronym",
  "bdi",
  "bdo",
  "big",
  "data",
  "font",
  "ins",
  "label",
  "mark",
  "nobr",
  "ruby",
  "small",
  "span",
  "sub",
  "sup",
  "time",
  "u",
  "wbr",
])

/**
 * The blocks of a document's body, or of a piece of HTML. `pictured` gives
 * the pictures the document comes with; without it only those written into
 * the page itself are kept, when `pictures` is given to keep them in.
 */
export function convert(
  root: Element,
  page = false,
  pictured: Pictured | null = null
): Converted {
  const body = find(root, named("body")) ?? root
  const article = page ? articleOf(body) : body
  const walk = new Walk(page ? length(article) : null, pictured)
  walk.all(
    // A site's own header, at the top of a page that marks no article.
    page && article === body
      ? body.children.filter(
          (child) =>
            !isElement(child) ||
            child.name !== "header" ||
            find(child, named("nav")) === undefined
        )
      : article.children,
    {}
  )
  walk.flush()
  return { blocks: walk.out, anchors: walk.anchors }
}

// The part of a web page that is its text, where the page marks one.
function articleOf(body: Element): Element {
  const main = find(
    body,
    (element) =>
      element.name === "main" || element.attributes["role"] === "main"
  )
  const within = main !== undefined && length(main) > 200 ? main : body
  const articles = findAll(within, named("article")).filter((article) =>
    // Not an article inside another, as a comment under a post is.
    findAll(within, named("article")).every(
      (other) =>
        other === article || find(other, (e) => e === article) === undefined
    )
  )
  const [only] = articles
  return articles.length === 1 &&
    only !== undefined &&
    length(only) > 200 &&
    length(only) >= length(within) * 0.4
    ? only
    : within
}

export type Page = Converted & {
  title: string | null
  author: string | null
  language: string | null
}

/** The pictures a page holds in itself, written out in its addresses. */
export const written =
  (pictures: Pictures): Pictured =>
  (src) =>
    src.startsWith("data:")
      ? pictures.add(src.slice(0, 96) + src.length, () => fromDataAddress(src))
      : null

/** A document of HTML with what it says of itself. */
export function readHtml(
  source: string,
  mode: "html" | "xhtml",
  page: boolean,
  pictured: Pictured | null = null
): Page {
  const root = parse(source, mode)
  const converted = convert(root, page, pictured)
  const head = find(root, named("head"))
  const meta = (key: string) =>
    head === undefined
      ? undefined
      : find(
          head,
          (element) =>
            element.name === "meta" &&
            (element.attributes["name"] ?? element.attributes["property"]) ===
              key
        )?.attributes["content"]
  const heading = converted.blocks.find(
    (block) => block.kind === "heading" && block.depth === 1
  )
  const titled = head === undefined ? undefined : find(head, named("title"))
  const title =
    meta("og:title") ??
    (titled === undefined ? undefined : textOf(titled)) ??
    (heading?.kind === "heading" ? heading.text : undefined)
  const html = find(root, named("html"))
  return {
    ...converted,
    title: title?.replace(/\s+/g, " ").trim() || null,
    author: meta("author")?.trim() || null,
    language:
      (html?.attributes["lang"] ?? html?.attributes["xml:lang"])?.trim() ||
      null,
  }
}
