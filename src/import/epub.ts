// EPUB, versions 2 and 3: a zip of XHTML pages, with a package file that
// lists them in order and a table of contents.

import { sorted } from "../lib/sorted"
import { convert, written } from "./html"
import {
  childOf,
  childrenOf,
  type Element,
  find,
  findAll,
  isElement,
  local,
  parse,
  textOf,
} from "./markup"
import type { Pictures } from "./pictures"
import { ImportError } from "./problems"
import type { Read, Unit } from "./sections"
import { decode, type Host } from "./text"
import { type Archive, fragmentOf, resolve } from "./zip"

type Entry = {
  title: string
  path: string
  fragment: string | null
  depth: number
}

const byLocal = (name: string) => (element: Element) =>
  local(element.name) === name

// Fonts may be scrambled in a book that is free to read; anything else
// encrypted is a book locked to its seller's app.
const FONT_SCRAMBLING = new Set([
  "http://www.idpf.org/2008/embedding",
  "http://ns.adobe.com/pdf/enc#RC",
])

function locked(archive: Archive, host: Host): boolean {
  const bytes = archive.read("META-INF/encryption.xml")
  if (bytes === null) {
    return false
  }
  return findAll(
    parse(decode(bytes, host), "xml"),
    byLocal("EncryptionMethod")
  ).some((method) => !FONT_SCRAMBLING.has(method.attributes["Algorithm"] ?? ""))
}

// The table of contents of an EPUB 3: nested lists of links.
function fromNav(root: Element, path: string): Entry[] {
  const nav =
    find(
      root,
      (element) =>
        element.name === "nav" &&
        (element.attributes["epub:type"] ?? "").split(/\s+/).includes("toc")
    ) ?? find(root, (element) => element.name === "nav")
  const entries: Entry[] = []
  const list = (under: Element, depth: number) => {
    const ol = childOf(under, "ol")
    for (const item of ol === undefined ? [] : childrenOf(ol, "li")) {
      const link = childOf(item, "a")
      const href = link?.attributes["href"]
      if (link !== undefined && href !== undefined) {
        entries.push({
          title: textOf(link),
          path: resolve(path, href),
          fragment: fragmentOf(href),
          depth,
        })
      }
      list(item, depth + 1)
    }
  }
  if (nav !== undefined) {
    list(nav, 0)
  }
  return entries
}

// The table of contents of an EPUB 2.
function fromNcx(root: Element, path: string): Entry[] {
  const entries: Entry[] = []
  const points = (under: Element, depth: number) => {
    for (const point of childrenOf(under).filter(byLocal("navPoint"))) {
      const label = find(point, byLocal("text"))
      const src = childrenOf(point).find(byLocal("content"))?.attributes["src"]
      if (label !== undefined && src !== undefined) {
        entries.push({
          title: textOf(label),
          path: resolve(path, src),
          fragment: fragmentOf(src),
          depth,
        })
      }
      points(point, depth + 1)
    }
  }
  const map = find(root, byLocal("navMap"))
  if (map !== undefined) {
    points(map, 0)
  }
  return entries
}

export function readEpub(
  archive: Archive,
  host: Host,
  pictures: Pictures
): Read {
  if (locked(archive, host)) {
    throw new ImportError("locked")
  }
  const xml = (path: string) => {
    const bytes = archive.read(path)
    return bytes === null ? null : parse(decode(bytes, host), "xml")
  }
  const container = xml("META-INF/container.xml")
  const packagePath =
    (container === null
      ? undefined
      : find(container, byLocal("rootfile"))?.attributes["full-path"]) ??
    archive.names.find((name) => /\.opf$/i.test(name))
  const opf = packagePath === undefined ? null : xml(packagePath)
  if (packagePath === undefined || opf === null) {
    throw new ImportError("broken")
  }
  const metadata = find(opf, byLocal("metadata"))
  const said = (name: string) => {
    const found =
      metadata === undefined ? undefined : find(metadata, byLocal(name))
    return found === undefined ? null : textOf(found).trim() || null
  }
  const items = new Map<
    string,
    { path: string; type: string; properties: string[] }
  >()
  for (const item of findAll(opf, byLocal("item"))) {
    const { id, href } = item.attributes
    if (id !== undefined && href !== undefined) {
      items.set(id, {
        path: resolve(packagePath, href),
        type: item.attributes["media-type"] ?? "",
        properties: (item.attributes["properties"] ?? "").split(/\s+/),
      })
    }
  }
  const spine = find(opf, byLocal("spine"))
  const nav = [...items.values()].find((item) =>
    item.properties.includes("nav")
  )
  const ncx =
    items.get(spine?.attributes["toc"] ?? "") ??
    [...items.values()].find((item) => item.type === "application/x-dtbncx+xml")
  let contents: Entry[] = []
  if (nav !== undefined) {
    const bytes = archive.read(nav.path)
    if (bytes !== null) {
      contents = fromNav(parse(decode(bytes, host), "xhtml"), nav.path)
    }
  }
  if (contents.length === 0 && ncx !== undefined) {
    const root = xml(ncx.path)
    if (root !== null) {
      contents = fromNcx(root, ncx.path)
    }
  }
  const units: Unit[] = []
  for (const ref of spine === undefined ? [] : childrenOf(spine)) {
    const item = items.get(ref.attributes["idref"] ?? "")
    if (
      !isElement(ref) ||
      item === undefined ||
      item === nav ||
      ref.attributes["linear"] === "no"
    ) {
      continue
    }
    const bytes = archive.read(item.path)
    if (bytes === null) {
      continue
    }
    // A page's pictures are files of the book, named from the page.
    const { blocks, anchors } = convert(
      parse(decode(bytes, host), "xhtml"),
      false,
      (src) => {
        if (src.startsWith("data:")) {
          return written(pictures)(src)
        }
        const path = resolve(item.path, src)
        return pictures.add(path, () => archive.read(path))
      }
    )
    // Where in the page each entry of the contents starts.
    const starts = sorted(
      contents
        .filter((entry) => entry.path === item.path)
        .map((entry) => ({
          entry,
          at: entry.fragment === null ? 0 : (anchors.get(entry.fragment) ?? 0),
        })),
      (a, b) => a.at - b.at
    )
      // Entries that start together are one part.
      .filter(
        (start, index, all) => index === 0 || all[index - 1]!.at !== start.at
      )
    const lead = blocks.slice(0, starts[0]?.at ?? blocks.length)
    if (lead.length > 0) {
      const last = units.at(-1)
      // A page the contents do not name goes on from the page before,
      // unless it opens with a heading of its own.
      if (last !== undefined && lead[0]!.kind !== "heading") {
        last.blocks.push(...lead)
      } else {
        units.push({ title: null, depth: 0, blocks: lead })
      }
    }
    starts.forEach((start, index) => {
      units.push({
        title: start.entry.title,
        depth: start.entry.depth,
        blocks: blocks.slice(start.at, starts[index + 1]?.at ?? blocks.length),
      })
    })
  }
  if (units.length === 0) {
    throw new ImportError("empty")
  }
  return {
    title: said("title"),
    author: said("creator"),
    language: said("language"),
    units,
  }
}
