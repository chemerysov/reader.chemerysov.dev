// Word's DOCX: a zip of XML, the text in `word/document.xml` as paragraphs
// of runs, with what the styles and the numbering mean in files beside it.

import { tabled } from "./html"
import { type Item, nested } from "./lists"
import { type Block, Inline, type Style } from "./markdown"
import {
  childrenOf,
  type Element,
  find,
  findAll,
  local,
  parse,
  textOf,
} from "./markup"
import { markOf, noted } from "./notes"
import type { Pictures } from "./pictures"
import { ImportError } from "./problems"
import type { Read } from "./sections"
import { decode, type Host } from "./text"
import { type Archive, resolve } from "./zip"

const is = (name: string) => (element: Element) => local(element.name) === name
const value = (element: Element | undefined) =>
  element?.attributes["w:val"] ?? element?.attributes["val"]
// A property that is there and not switched off.
const on = (element: Element | undefined) =>
  element !== undefined &&
  !["0", "false", "off", "none"].includes(value(element) ?? "")

type Kind =
  | { kind: "heading"; depth: number }
  | { kind: "quote" }
  | { kind: "skipped" }
  | null

function stylesOf(root: Element | null): Map<string, Kind> {
  const found = new Map<
    string,
    { name: string; based: string | null; outline: number | null }
  >()
  for (const style of root === null ? [] : findAll(root, is("style"))) {
    const id = style.attributes["w:styleId"]
    if (id === undefined) {
      continue
    }
    const outline = value(find(style, is("outlineLvl")))
    found.set(id, {
      name: (value(childrenOf(style).find(is("name"))) ?? id).toLowerCase(),
      based: value(childrenOf(style).find(is("basedOn"))) ?? null,
      outline: outline === undefined ? null : Number(outline),
    })
  }
  const kinds = new Map<string, Kind>()
  const kindOf = (id: string, depth = 0): Kind => {
    const style = found.get(id)
    if (style === undefined || depth > 8) {
      return null
    }
    const heading = /^heading (\d)$/.exec(style.name)?.[1]
    if (heading !== undefined) {
      return { kind: "heading", depth: Number(heading) }
    }
    if (style.name === "title") {
      return { kind: "heading", depth: 1 }
    }
    // A table of contents is page numbers, of no use when listening.
    if (/^toc \d|^toc heading|^table of figures/.test(style.name)) {
      return { kind: "skipped" }
    }
    if (/quot/.test(style.name)) {
      return { kind: "quote" }
    }
    if (style.outline !== null && style.outline < 9) {
      return { kind: "heading", depth: style.outline + 1 }
    }
    return style.based === null ? null : kindOf(style.based, depth + 1)
  }
  for (const id of found.keys()) {
    kinds.set(id, kindOf(id))
  }
  return kinds
}

// For each list and level, whether it is numbered; null for no list.
function numberingOf(
  root: Element | null
): (id: string, level: number) => boolean | null {
  const formats = new Map<string, Map<number, string>>()
  const lists = new Map<string, string>()
  if (root !== null) {
    for (const abstract of findAll(root, is("abstractNum"))) {
      const levels = new Map<number, string>()
      for (const level of childrenOf(abstract).filter(is("lvl"))) {
        levels.set(
          Number(level.attributes["w:ilvl"] ?? 0),
          value(childrenOf(level).find(is("numFmt"))) ?? "decimal"
        )
      }
      formats.set(abstract.attributes["w:abstractNumId"] ?? "", levels)
    }
    for (const num of findAll(root, is("num"))) {
      lists.set(
        num.attributes["w:numId"] ?? "",
        value(childrenOf(num).find(is("abstractNumId"))) ?? ""
      )
    }
  }
  return (id, level) => {
    if (id === "0") {
      return null
    }
    const format = formats.get(lists.get(id) ?? "")?.get(level) ?? "bullet"
    return format === "none" ? null : format !== "bullet"
  }
}

class Reading {
  #pictured: (id: string) => string | null
  #links: Map<string, string>
  #styles: Map<string, Kind>
  #numbered: (id: string, level: number) => boolean | null
  #notes: (kind: string, id: string) => Element | undefined
  // The notes pointed to in the paragraph being read, and how many so far.
  #waiting: Block[] = []
  #count = 0
  constructor(
    links: Map<string, string>,
    styles: Map<string, Kind>,
    numbered: (id: string, level: number) => boolean | null,
    pictured: (id: string) => string | null,
    notes: (kind: string, id: string) => Element | undefined
  ) {
    this.#notes = notes
    this.#pictured = pictured
    this.#links = links
    this.#styles = styles
    this.#numbered = numbered
  }

  /** `cell` leaves the notes of a cell to be read after its table. */
  blocks(container: Element, cell = false): Block[] {
    const out: Block[] = []
    let items: Item[] = []
    const end = () => {
      if (items.length > 0) {
        out.push(...nested(items))
        items = []
      }
    }
    const settled = () => (cell ? [] : this.#waiting.splice(0))
    const each = (under: Element) => {
      for (const child of childrenOf(under)) {
        switch (local(child.name)) {
          case "p": {
            const boxes: Block[] = []
            const inline = new Inline()
            this.runs(child, {}, inline, boxes)
            const properties = childrenOf(child).find(is("pPr"))
            const style =
              this.#styles.get(
                value(
                  properties && childrenOf(properties).find(is("pStyle"))
                ) ?? ""
              ) ?? null
            const outline = value(
              properties && childrenOf(properties).find(is("outlineLvl"))
            )
            const numbering =
              properties && childrenOf(properties).find(is("numPr"))
            const level = Number(
              value(numbering && find(numbering, is("ilvl"))) ?? 0
            )
            const list = value(numbering && find(numbering, is("numId")))
            const ordered =
              list === undefined ? null : this.#numbered(list, level)
            if (!inline.empty && style?.kind !== "skipped") {
              const depth =
                style?.kind === "heading"
                  ? style.depth
                  : outline !== undefined && Number(outline) < 9
                    ? Number(outline) + 1
                    : null
              if (depth !== null) {
                end()
                out.push({
                  kind: "heading",
                  depth,
                  text: inline.write("plain"),
                })
              } else if (ordered !== null) {
                items.push({
                  level,
                  ordered,
                  blocks: [
                    { kind: "paragraph", text: inline.write() },
                    ...settled(),
                  ],
                })
              } else {
                end()
                const paragraph: Block = {
                  kind: "paragraph",
                  text: inline.write(),
                }
                out.push(
                  style?.kind === "quote"
                    ? { kind: "quote", blocks: [paragraph] }
                    : paragraph
                )
              }
            }
            if (boxes.length > 0) {
              end()
              out.push(...boxes)
            }
            if (this.#waiting.length > 0 && !cell) {
              end()
              out.push(...settled())
            }
            break
          }
          case "tbl":
            end()
            out.push(
              ...tabled(
                childrenOf(child)
                  .filter(is("tr"))
                  .map((row) =>
                    childrenOf(row)
                      .filter(is("tc"))
                      .map((inner) => this.blocks(inner, true))
                  )
              ),
              ...settled()
            )
            break
          case "sdt":
          case "sdtContent":
          case "customXml":
          case "smartTag":
          case "ins":
            each(child)
            break
        }
      }
    }
    each(container)
    end()
    return out
  }

  /** What a paragraph says, and the text boxes anchored in it. */
  runs(under: Element, style: Style, inline: Inline, boxes: Block[]) {
    for (const child of childrenOf(under)) {
      switch (local(child.name)) {
        case "r":
          this.run(child, style, inline, boxes)
          break
        case "hyperlink": {
          const id = child.attributes["r:id"]
          this.runs(
            child,
            {
              ...style,
              href: id === undefined ? null : (this.#links.get(id) ?? null),
            },
            inline,
            boxes
          )
          break
        }
        case "AlternateContent": {
          const fallback =
            childrenOf(child).find(is("Fallback")) ??
            childrenOf(child).find(is("Choice"))
          if (fallback !== undefined) {
            this.runs(fallback, style, inline, boxes)
          }
          break
        }
        case "ins":
        case "smartTag":
        case "sdt":
        case "sdtContent":
        case "fldSimple":
        case "customXml":
        case "bdo":
        case "dir":
          this.runs(child, style, inline, boxes)
          break
      }
    }
  }

  /** The mark of a note, which is read once its paragraph is over. */
  note(mark: Element, inline: Inline) {
    const note = this.#notes(
      local(mark.name) === "endnoteReference" ? "endnote" : "footnote",
      mark.attributes["w:id"] ?? ""
    )
    if (note === undefined) {
      return
    }
    const label = String(++this.#count)
    inline.add(markOf(label))
    // What is said in the note may not wait in it.
    const outer = this.#waiting
    this.#waiting = []
    const blocks = this.blocks(note)
    this.#waiting = outer
    if (blocks.length > 0) {
      this.#waiting.push(noted(label, blocks))
    }
  }

  run(run: Element, outer: Style, inline: Inline, boxes: Block[]) {
    const properties = childrenOf(run).find(is("rPr"))
    const property = (name: string) =>
      properties && childrenOf(properties).find(is(name))
    if (on(property("vanish"))) {
      return
    }
    const style: Style = {
      ...outer,
      ...(on(property("b")) && { bold: true }),
      ...(on(property("i")) && { italic: true }),
      ...((on(property("strike")) || on(property("dstrike"))) && {
        strike: true,
      }),
    }
    for (const child of childrenOf(run)) {
      switch (local(child.name)) {
        // A field's instructions are in an element of their own.
        case "t":
          inline.add(textOf(child), style)
          break
        case "tab":
          inline.add(" ", style)
          break
        case "footnoteReference":
        case "endnoteReference":
          this.note(child, inline)
          break
        case "br":
          if (!["page", "column"].includes(child.attributes["w:type"] ?? "")) {
            inline.break()
          }
          break
        case "cr":
          inline.break()
          break
        case "noBreakHyphen":
          inline.add("-", style)
          break
        case "AlternateContent": {
          const fallback =
            childrenOf(child).find(is("Fallback")) ??
            childrenOf(child).find(is("Choice"))
          if (fallback !== undefined) {
            this.pictures(fallback, style, inline)
            for (const box of findAll(fallback, is("txbxContent"))) {
              boxes.push(...this.blocks(box))
            }
          }
          break
        }
        case "drawing":
        case "pict":
        case "object":
          this.pictures(child, style, inline)
          for (const box of findAll(child, is("txbxContent"))) {
            boxes.push(...this.blocks(box))
          }
          break
      }
    }
  }

  // The pictures of a drawing, each named by a link of the document.
  pictures(drawing: Element, style: Style, inline: Inline) {
    const described =
      find(drawing, is("docPr"))?.attributes["descr"] ??
      find(drawing, is("docPr"))?.attributes["title"] ??
      find(drawing, is("imagedata"))?.attributes["o:title"] ??
      ""
    for (const found of findAll(
      drawing,
      (element) => is("blip")(element) || is("imagedata")(element)
    )) {
      const id = found.attributes["r:embed"] ?? found.attributes["r:id"]
      const address = id === undefined ? null : this.#pictured(id)
      if (address !== null) {
        inline.picture(address, described, style)
      }
    }
  }
}

export function readDocx(
  archive: Archive,
  host: Host,
  pictures: Pictures
): Read {
  const xml = (path: string) => {
    const bytes = archive.read(path)
    return bytes === null ? null : parse(decode(bytes, host), "xml")
  }
  const packageLinks = xml("_rels/.rels")
  const main =
    (packageLinks === null
      ? undefined
      : find(packageLinks, (link) =>
          (link.attributes["Type"] ?? "").endsWith("/officeDocument")
        )?.attributes["Target"]
    )?.replace(/^\//, "") ?? "word/document.xml"
  const document = xml(main)
  const body = document === null ? undefined : find(document, is("body"))
  if (body === undefined) {
    throw new ImportError("broken")
  }
  const links = new Map<string, string>()
  // The files of the document that its links name, pictures among them.
  const parts = new Map<string, string>()
  const relations = xml(main.replace(/([^/]+)$/, "_rels/$1.rels"))
  for (const link of relations === null
    ? []
    : findAll(relations, is("Relationship"))) {
    const id = link.attributes["Id"] ?? ""
    const to = link.attributes["Target"] ?? ""
    if (link.attributes["TargetMode"] === "External") {
      links.set(id, to)
    } else {
      parts.set(id, resolve(main, to))
    }
  }
  const notes = new Map<string, Element>()
  for (const kind of ["footnote", "endnote"]) {
    const root = xml(resolve(main, `${kind}s.xml`))
    for (const note of root === null ? [] : findAll(root, is(kind))) {
      // Those of another type are the lines drawn above the notes.
      if ((note.attributes["w:type"] ?? "normal") === "normal") {
        notes.set(`${kind} ${note.attributes["w:id"] ?? ""}`, note)
      }
    }
  }
  const reading = new Reading(
    links,
    stylesOf(xml(resolve(main, "styles.xml"))),
    numberingOf(xml(resolve(main, "numbering.xml"))),
    (id) => {
      const path = parts.get(id)
      return path === undefined
        ? null
        : pictures.add(path, () => archive.read(path))
    },
    (kind, id) => notes.get(`${kind} ${id}`)
  )
  const properties = xml("docProps/core.xml")
  const said = (name: string) => {
    const found = properties === null ? undefined : find(properties, is(name))
    return found === undefined ? null : textOf(found).trim() || null
  }
  return {
    title: said("title"),
    author: said("creator"),
    language: null,
    units: [{ title: null, depth: 0, blocks: reading.blocks(body) }],
  }
}
