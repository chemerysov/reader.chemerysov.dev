// FictionBook 2: one XML file, a book as sections inside sections.

import { tabled } from "./html"
import { type Block, Inline, type Style } from "./markdown"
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
import { labelOf, markOf, noted } from "./notes"
import { fromBase64, type Pictures } from "./pictures"
import { ImportError } from "./problems"
import type { Read, Unit } from "./sections"

const STYLES: Record<string, Style> = {
  emphasis: { italic: true },
  strong: { bold: true },
  strikethrough: { strike: true },
  code: { code: true },
}

/** What the blocks of a book take from the rest of its file. */
type Book = {
  pictured: (href: string | undefined) => string | null
  notes: Map<string, Element>
  /** The notes pointed to in the paragraph or table being read. */
  waiting: Block[]
}

const settled = (book: Book) => book.waiting.splice(0)

function inline(nodes: Node[], style: Style, into: Inline, book: Book) {
  for (const node of nodes) {
    if (!isElement(node)) {
      into.add(node.replace(/\s+/g, " "), style)
    } else if (node.name === "a") {
      const href =
        node.attributes["l:href"] ??
        node.attributes["xlink:href"] ??
        node.attributes["href"]
      if (node.attributes["type"] === "note") {
        const label = labelOf(textOf(node)) ?? "*"
        into.add(markOf(label))
        const note = book.notes.get(href?.replace(/^#/, "") ?? "")
        if (note !== undefined) {
          // Its title is its number.
          const said = blocks(
            {
              ...note,
              children: note.children.filter(
                (child) => !isElement(child) || child.name !== "title"
              ),
            },
            1,
            // What a note points to is not read in it.
            { ...book, notes: new Map(), waiting: [] }
          )
          if (said.length > 0) {
            book.waiting.push(noted(label, said))
          }
        }
      } else {
        inline(node.children, { ...style, href: href ?? null }, into, book)
      }
    } else if (node.name === "image") {
      const address = book.pictured(
        node.attributes["l:href"] ??
          node.attributes["xlink:href"] ??
          node.attributes["href"]
      )
      if (address !== null) {
        into.picture(address, node.attributes["alt"] ?? "", style)
      }
    } else {
      inline(node.children, { ...style, ...STYLES[node.name] }, into, book)
    }
  }
}

function blocks(container: Element, depth: number, book: Book): Block[] {
  const line = (element: Element, style: Style = {}): Inline => {
    const into = new Inline()
    inline(element.children, style, into, book)
    return into
  }
  const out: Block[] = []
  for (const child of childrenOf(container)) {
    switch (child.name) {
      case "title": {
        const words = childrenOf(child, "p")
          .map((each) => line(each).write("plain"))
          .filter((each) => each !== "")
          .join(" ")
        if (words !== "") {
          out.push({ kind: "heading", depth: Math.min(6, depth), text: words })
        }
        break
      }
      case "subtitle": {
        const words = line(child)
        if (!words.empty) {
          out.push({
            kind: "heading",
            depth: Math.min(6, depth + 1),
            text: words.write("plain"),
          })
        }
        break
      }
      case "p": {
        const words = line(child)
        if (!words.empty) {
          out.push({ kind: "paragraph", text: words.write() })
        }
        out.push(...settled(book))
        break
      }
      case "text-author": {
        const words = line(child, { italic: true })
        if (!words.empty) {
          out.push({ kind: "paragraph", text: words.write() })
        }
        break
      }
      case "epigraph":
      case "cite":
      case "annotation": {
        const inner = blocks(child, depth, book)
        if (inner.length > 0) {
          out.push({ kind: "quote", blocks: inner })
        }
        break
      }
      case "poem":
        out.push(...blocks(child, depth + 1, book))
        break
      case "stanza": {
        // The lines of a stanza stay lines of one paragraph.
        const verses = new Inline()
        for (const verse of childrenOf(child, "v")) {
          if (!verses.empty) {
            verses.break()
          }
          inline(verse.children, {}, verses, book)
        }
        if (!verses.empty) {
          out.push({ kind: "paragraph", text: verses.write() })
        }
        out.push(...settled(book))
        break
      }
      case "table":
        out.push(
          ...tabled(
            childrenOf(child, "tr").map((row) =>
              childrenOf(row)
                .filter(named("td", "th"))
                .map((cell): Block[] => {
                  const words = line(cell)
                  return words.empty
                    ? []
                    : [{ kind: "paragraph", text: words.write() }]
                })
            )
          ),
          ...settled(book)
        )
        break
      // A picture between paragraphs.
      case "image": {
        const picture = new Inline()
        inline([child], {}, picture, book)
        if (!picture.empty) {
          out.push({ kind: "paragraph", text: picture.write() })
        }
        break
      }
      case "section":
        out.push(...blocks(child, depth + 1, book))
        break
    }
  }
  return out
}

export function readFb2(source: string, pictures: Pictures): Read {
  const root = parse(source, "xml")
  // Its pictures are at its end, each written out in base64 under a name.
  const pictured: Book["pictured"] = (href) => {
    const id = href?.replace(/^#/, "")
    const binary =
      id === undefined
        ? undefined
        : find(
            root,
            (element) =>
              element.name === "binary" && element.attributes["id"] === id
          )
    return binary === undefined
      ? null
      : pictures.add(id ?? "", () => fromBase64(textOf(binary)))
  }
  const whole = find(root, named("FictionBook"))
  // The first body is the book; the others are its notes.
  const [body, ...others] = whole === undefined ? [] : childrenOf(whole, "body")
  if (body === undefined) {
    throw new ImportError("broken")
  }
  const book: Book = {
    pictured,
    notes: new Map(
      others
        .flatMap((each) => findAll(each, named("section")))
        .map((note) => [note.attributes["id"] ?? "", note])
    ),
    waiting: [],
  }
  const info = find(root, named("title-info"))
  const said = (name: string) => {
    const found = info === undefined ? undefined : find(info, named(name))
    return found === undefined ? null : textOf(found).trim() || null
  }
  const author = info === undefined ? undefined : find(info, named("author"))
  const units: Unit[] = []
  const lead = blocks(
    {
      ...body,
      children: body.children.filter(
        (child) => !isElement(child) || child.name !== "section"
      ),
    },
    1,
    book
  )
  if (lead.length > 0) {
    units.push({ title: null, depth: 0, blocks: lead })
  }
  for (const section of childrenOf(body, "section")) {
    units.push({ title: null, depth: 0, blocks: blocks(section, 2, book) })
  }
  return {
    title: said("book-title"),
    author:
      author === undefined
        ? null
        : ["first-name", "middle-name", "last-name"]
            .map((part) => textOf(find(author, named(part)) ?? "").trim())
            .filter((part) => part !== "")
            .join(" ") || null,
    language: said("lang"),
    units,
  }
}
