// FictionBook 2: one XML file, a book as sections inside sections.

import { tabled } from "./html"
import { type Block, Inline, type Style } from "./markdown"
import {
  childrenOf,
  type Element,
  find,
  isElement,
  named,
  type Node,
  parse,
  textOf,
} from "./markup"
import { fromBase64, type Pictures } from "./pictures"
import { ImportError } from "./problems"
import type { Read, Unit } from "./sections"

const STYLES: Record<string, Style> = {
  emphasis: { italic: true },
  strong: { bold: true },
  strikethrough: { strike: true },
  code: { code: true },
}

type Pictured = (href: string | undefined) => string | null

function inline(nodes: Node[], style: Style, into: Inline, pictured: Pictured) {
  for (const node of nodes) {
    if (!isElement(node)) {
      into.add(node.replace(/\s+/g, " "), style)
    } else if (node.name === "a") {
      // A link to a note is the note's number.
      if (node.attributes["type"] !== "note") {
        const href =
          node.attributes["l:href"] ??
          node.attributes["xlink:href"] ??
          node.attributes["href"]
        inline(node.children, { ...style, href: href ?? null }, into, pictured)
      }
    } else if (node.name === "image") {
      const address = pictured(
        node.attributes["l:href"] ??
          node.attributes["xlink:href"] ??
          node.attributes["href"]
      )
      if (address !== null) {
        into.picture(address, node.attributes["alt"] ?? "", style)
      }
    } else {
      inline(node.children, { ...style, ...STYLES[node.name] }, into, pictured)
    }
  }
}

function blocks(
  container: Element,
  depth: number,
  pictured: Pictured
): Block[] {
  const line = (element: Element, style: Style = {}): Inline => {
    const into = new Inline()
    inline(element.children, style, into, pictured)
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
        const inner = blocks(child, depth, pictured)
        if (inner.length > 0) {
          out.push({ kind: "quote", blocks: inner })
        }
        break
      }
      case "poem":
        out.push(...blocks(child, depth + 1, pictured))
        break
      case "stanza": {
        // The lines of a stanza stay lines of one paragraph.
        const verses = new Inline()
        for (const verse of childrenOf(child, "v")) {
          if (!verses.empty) {
            verses.break()
          }
          inline(verse.children, {}, verses, pictured)
        }
        if (!verses.empty) {
          out.push({ kind: "paragraph", text: verses.write() })
        }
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
          )
        )
        break
      // A picture between paragraphs.
      case "image": {
        const picture = new Inline()
        inline([child], {}, picture, pictured)
        if (!picture.empty) {
          out.push({ kind: "paragraph", text: picture.write() })
        }
        break
      }
      case "section":
        out.push(...blocks(child, depth + 1, pictured))
        break
    }
  }
  return out
}

export function readFb2(source: string, pictures: Pictures): Read {
  const root = parse(source, "xml")
  // Its pictures are at its end, each written out in base64 under a name.
  const pictured: Pictured = (href) => {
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
  const book = find(root, named("FictionBook"))
  // The first body is the book; the others are its notes.
  const body = book === undefined ? undefined : childrenOf(book, "body")[0]
  if (body === undefined) {
    throw new ImportError("broken")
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
    pictured
  )
  if (lead.length > 0) {
    units.push({ title: null, depth: 0, blocks: lead })
  }
  for (const section of childrenOf(body, "section")) {
    units.push({ title: null, depth: 0, blocks: blocks(section, 2, pictured) })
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
