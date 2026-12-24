// PowerPoint's PPTX: a zip with an XML file for each slide.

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
import type { Pictures } from "./pictures"
import { ImportError } from "./problems"
import type { Read, Unit } from "./sections"
import { decode, type Host } from "./text"
import { type Archive, resolve } from "./zip"

const is = (name: string) => (element: Element) => local(element.name) === name

function paragraph(element: Element): Inline {
  const inline = new Inline()
  for (const child of childrenOf(element)) {
    switch (local(child.name)) {
      case "r": {
        const properties = childrenOf(child).find(is("rPr"))?.attributes
        const style: Style = {
          ...(properties?.["b"] === "1" && { bold: true }),
          ...(properties?.["i"] === "1" && { italic: true }),
        }
        inline.add(textOf(childrenOf(child).find(is("t")) ?? ""), style)
        break
      }
      case "br":
        inline.break()
        break
      // A field is the slide's number or the date.
    }
  }
  return inline
}

// The paragraphs of a shape or a cell: its text body.
function body(under: Element, listed: boolean): Block[] {
  const items: Item[] = []
  const out: Block[] = []
  for (const each of childrenOf(under).filter(is("p"))) {
    const inline = paragraph(each)
    if (inline.empty) {
      continue
    }
    const block: Block = { kind: "paragraph", text: inline.write() }
    if (listed) {
      items.push({
        level: Number(childrenOf(each).find(is("pPr"))?.attributes["lvl"] ?? 0),
        ordered: false,
        blocks: [block],
      })
    } else {
      out.push(block)
    }
  }
  return items.length > 0 ? nested(items) : out
}

function slide(
  root: Element,
  number: number,
  pictured: (id: string) => string | null
): Block[] {
  const blocks: Block[] = []
  let titled = false
  const shapes = (under: Element) => {
    for (const child of childrenOf(under)) {
      switch (local(child.name)) {
        case "sp": {
          const text = childrenOf(child).find(is("txBody"))
          if (text === undefined) {
            break
          }
          const place = find(child, is("ph"))
          const type = place?.attributes["type"]
          if (type === "title" || type === "ctrTitle") {
            const words = childrenOf(text)
              .filter(is("p"))
              .map((each) => paragraph(each).write("plain"))
              .filter((each) => each !== "")
              .join(" ")
            if (words !== "") {
              blocks.unshift({ kind: "heading", depth: 2, text: words })
              titled = true
            }
          } else if (!["sldNum", "dt", "ftr", "hdr"].includes(type ?? "")) {
            // The body of a slide is a list; a box of text is paragraphs.
            blocks.push(
              ...body(text, place !== undefined && type !== "subTitle")
            )
          }
          break
        }
        case "graphicFrame":
          for (const table of findAll(child, is("tbl"))) {
            blocks.push(
              ...tabled(
                childrenOf(table)
                  .filter(is("tr"))
                  .map((row) =>
                    childrenOf(row)
                      .filter(is("tc"))
                      .map((cell) => {
                        const text = childrenOf(cell).find(is("txBody"))
                        return text === undefined ? [] : body(text, false)
                      })
                  )
              )
            )
          }
          break
        case "pic": {
          const id = find(child, is("blip"))?.attributes["r:embed"]
          const address = id === undefined ? null : pictured(id)
          if (address !== null) {
            const inline = new Inline()
            inline.picture(
              address,
              find(child, is("cNvPr"))?.attributes["descr"] ?? ""
            )
            blocks.push({ kind: "paragraph", text: inline.write() })
          }
          break
        }
        case "grpSp":
          shapes(child)
          break
      }
    }
  }
  const tree = find(root, is("spTree"))
  if (tree !== undefined) {
    shapes(tree)
  }
  if (!titled) {
    blocks.unshift({ kind: "heading", depth: 2, text: `Slide ${number}` })
  }
  return blocks
}

export function readPptx(
  archive: Archive,
  host: Host,
  pictures: Pictures
): Read {
  const xml = (path: string) => {
    const bytes = archive.read(path)
    return bytes === null ? null : parse(decode(bytes, host), "xml")
  }
  const main = "ppt/presentation.xml"
  const presentation = xml(main)
  const relations = xml("ppt/_rels/presentation.xml.rels")
  if (presentation === null || relations === null) {
    throw new ImportError("broken")
  }
  const targets = new Map<string, string>()
  for (const link of findAll(relations, is("Relationship"))) {
    targets.set(link.attributes["Id"] ?? "", link.attributes["Target"] ?? "")
  }
  const units: Unit[] = []
  for (const listed of findAll(presentation, is("sldId"))) {
    const target = targets.get(listed.attributes["r:id"] ?? "")
    const path = target === undefined ? null : resolve(main, target)
    const root = path === null ? null : xml(path)
    if (path !== null && root !== null) {
      // A slide's pictures are named by links of its own.
      const links = xml(path.replace(/([^/]+)$/, "_rels/$1.rels"))
      const parts = new Map<string, string>()
      for (const link of links === null
        ? []
        : findAll(links, is("Relationship"))) {
        parts.set(
          link.attributes["Id"] ?? "",
          resolve(path, link.attributes["Target"] ?? "")
        )
      }
      units.push({
        title: null,
        depth: 0,
        blocks: slide(root, units.length + 1, (id) => {
          const file = parts.get(id)
          return file === undefined
            ? null
            : pictures.add(file, () => archive.read(file))
        }),
      })
    }
  }
  if (units.length === 0) {
    throw new ImportError("empty")
  }
  const properties = xml("docProps/core.xml")
  const said = (name: string) => {
    const found = properties === null ? undefined : find(properties, is(name))
    return found === undefined ? null : textOf(found).trim() || null
  }
  return {
    title: said("title"),
    author: said("creator"),
    language: null,
    units,
  }
}
