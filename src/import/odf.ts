// OpenDocument: text (ODT) and slides (ODP), a zip with the words in
// `content.xml`.

import { tabled } from "./html"
import { type Block, Inline, type Style } from "./markdown"
import {
  childrenOf,
  type Element,
  find,
  findAll,
  isElement,
  type Node,
  parse,
  textOf,
} from "./markup"
import { labelOf, markOf, noted } from "./notes"
import type { Pictures } from "./pictures"
import { ImportError } from "./problems"
import type { Read, Unit } from "./sections"
import { decode, type Host } from "./text"
import type { Archive } from "./zip"

const named = (name: string) => (element: Element) => element.name === name

class Reading {
  // What each style of a run of text means.
  #styles = new Map<string, Style>()
  // The lists whose first level is numbered.
  #ordered = new Set<string>()
  #pictured: (href: string) => string | null
  // The notes set in the paragraph or table being read.
  #waiting: Block[] = []

  constructor(roots: Element[], pictured: (href: string) => string | null) {
    this.#pictured = pictured
    for (const root of roots) {
      for (const style of findAll(root, named("style:style"))) {
        const text = childrenOf(style, "style:text-properties")[0]?.attributes
        const name = style.attributes["style:name"]
        if (text !== undefined && name !== undefined) {
          this.#styles.set(name, {
            ...(text["fo:font-weight"] === "bold" && { bold: true }),
            ...(text["fo:font-style"] === "italic" && { italic: true }),
            ...((text["style:text-line-through-style"] ?? "none") !==
              "none" && { strike: true }),
          })
        }
      }
      for (const list of findAll(root, named("text:list-style"))) {
        if (childrenOf(list)[0]?.name === "text:list-level-style-number") {
          this.#ordered.add(list.attributes["style:name"] ?? "")
        }
      }
    }
  }

  inline(nodes: Node[], style: Style, into: Inline) {
    for (const node of nodes) {
      if (!isElement(node)) {
        into.add(node, style)
        continue
      }
      switch (node.name) {
        case "text:span":
          this.inline(
            node.children,
            {
              ...style,
              ...this.#styles.get(node.attributes["text:style-name"] ?? ""),
            },
            into
          )
          break
        case "text:a":
          this.inline(
            node.children,
            { ...style, href: node.attributes["xlink:href"] ?? null },
            into
          )
          break
        case "text:s":
          into.add(" ", style)
          break
        case "text:tab":
          into.add(" ", style)
          break
        case "text:line-break":
          into.break()
          break
        case "draw:frame":
          this.picture(node, style, into)
          break
        case "text:note": {
          const [citation] = childrenOf(node, "text:note-citation")
          const [body] = childrenOf(node, "text:note-body")
          const label =
            citation === undefined ? null : labelOf(textOf(citation))
          if (body !== undefined && label !== null) {
            into.add(markOf(label))
            const blocks = this.blocks(body)
            if (blocks.length > 0) {
              this.#waiting.push(noted(label, blocks))
            }
          }
          break
        }
        // What was changed or commented on.
        case "office:annotation":
        case "text:tracked-changes":
          break
        default:
          this.inline(node.children, style, into)
      }
    }
  }

  // The picture a frame holds, if it holds one.
  picture(frame: Element, style: Style, into: Inline) {
    const href = childrenOf(frame, "draw:image")[0]?.attributes["xlink:href"]
    const address = href === undefined ? null : this.#pictured(href)
    if (address !== null) {
      const described =
        childrenOf(frame, "svg:desc")[0] ?? childrenOf(frame, "svg:title")[0]
      into.picture(
        address,
        described === undefined ? "" : textOf(described),
        style
      )
    }
  }

  /** `cell` leaves the notes of a cell to be read after its table. */
  blocks(container: Element, ordered = false, cell = false): Block[] {
    const out: Block[] = []
    const settle = () => {
      if (!cell) {
        out.push(...this.#waiting.splice(0))
      }
    }
    for (const child of childrenOf(container)) {
      switch (child.name) {
        // A frame that stands by itself, as on a slide.
        case "draw:frame": {
          const inline = new Inline()
          this.picture(child, {}, inline)
          if (!inline.empty) {
            out.push({ kind: "paragraph", text: inline.write() })
          }
          out.push(...this.blocks(child, ordered))
          break
        }
        case "text:h":
        case "text:p": {
          const inline = new Inline()
          this.inline(
            child.children,
            this.#styles.get(child.attributes["text:style-name"] ?? "") ?? {},
            inline
          )
          if (!inline.empty) {
            out.push(
              child.name === "text:h"
                ? {
                    kind: "heading",
                    depth: Number(child.attributes["text:outline-level"] ?? 1),
                    text: inline.write("plain"),
                  }
                : { kind: "paragraph", text: inline.write() }
            )
          }
          settle()
          // The boxes of text anchored in it.
          for (const box of findAll(child, named("draw:text-box"))) {
            out.push(...this.blocks(box))
          }
          break
        }
        case "text:list": {
          const style = child.attributes["text:style-name"]
          const numbered =
            style === undefined ? ordered : this.#ordered.has(style)
          const items = childrenOf(child)
            .filter(
              (item) =>
                item.name === "text:list-item" ||
                item.name === "text:list-header"
            )
            .map((item) => this.blocks(item, numbered))
            .filter((item) => item.length > 0)
          if (items.length > 0) {
            out.push({ kind: "list", ordered: numbered, start: 1, items })
          }
          break
        }
        case "table:table":
          out.push(
            ...tabled(
              findAll(child, named("table:table-row"))
                // Not the rows of a table inside a cell.
                .filter((row) =>
                  [child, ...childrenOf(child)].some((parent) =>
                    parent.children.includes(row)
                  )
                )
                .map((row) =>
                  childrenOf(row, "table:table-cell").map((each) =>
                    this.blocks(each, false, true)
                  )
                )
            )
          )
          settle()
          break
        // A table of contents is page numbers.
        case "text:table-of-content":
        case "text:tracked-changes":
        case "office:forms":
        case "presentation:notes":
          break
        default:
          out.push(...this.blocks(child, ordered))
      }
    }
    return out
  }
}

export function readOdf(
  archive: Archive,
  host: Host,
  slides: boolean,
  pictures: Pictures
): Read {
  const xml = (path: string) => {
    const bytes = archive.read(path)
    return bytes === null ? null : parse(decode(bytes, host), "xml")
  }
  const content = xml("content.xml")
  const body =
    content === null ? undefined : find(content, named("office:body"))
  if (content === null || body === undefined) {
    throw new ImportError("broken")
  }
  const styles = xml("styles.xml")
  const reading = new Reading(
    styles === null ? [content] : [content, styles],
    (href) => pictures.add(href, () => archive.read(href.replace(/^\.\//, "")))
  )
  const meta = xml("meta.xml")
  const said = (name: string) => {
    const found = meta === null ? undefined : find(meta, named(name))
    return found === undefined ? null : textOf(found).trim() || null
  }
  let units: Unit[]
  if (slides) {
    units = findAll(body, named("draw:page")).map((page, index) => {
      const blocks: Block[] = []
      for (const frame of childrenOf(page)) {
        // The frame itself may be a picture.
        const inner = reading.blocks({ ...page, children: [frame] })
        const [first] = inner
        // The title of a slide is its heading.
        if (
          frame.attributes["presentation:class"] === "title" &&
          first?.kind === "paragraph"
        ) {
          inner[0] = { kind: "heading", depth: 2, text: first.text }
        }
        blocks.push(...inner)
      }
      if (blocks[0]?.kind !== "heading") {
        blocks.unshift({
          kind: "heading",
          depth: 2,
          text: `Slide ${index + 1}`,
        })
      }
      return { title: null, depth: 0, blocks }
    })
  } else {
    units = [{ title: null, depth: 0, blocks: reading.blocks(body) }]
  }
  return {
    title: said("dc:title"),
    author: said("meta:initial-creator") ?? said("dc:creator"),
    language: said("dc:language"),
    units,
  }
}
