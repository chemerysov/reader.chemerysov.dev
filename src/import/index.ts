// A file of any kind Reader opens, told by how it starts rather than by its
// name, and made into a text or a book.

import { Compound, readDoc } from "./doc"
import { readDocx } from "./docx"
import { readEpub } from "./epub"
import { readFb2 } from "./fb2"
import { readHtml, written } from "./html"
import { isMessage, readMessage } from "./mime"
import { readMobi } from "./mobi"
import { readOdf } from "./odf"
import { Pictures } from "./pictures"
import { readPptx } from "./pptx"
import { ImportError } from "./problems"
import { readRtf } from "./rtf"
import {
  assemble,
  assembleText,
  type Imported,
  LONGEST_TEXT,
  type Read,
} from "./sections"
import { isSubtitles, readSubtitles } from "./subtitles"
import { ascii, decode, type Host, isText } from "./text"
import { readWebArchive } from "./webarchive"
import { Archive } from "./zip"

export { ImportError, PROBLEMS, type Problem } from "./problems"
export type { Picture } from "./pictures"
export type { Imported, Section, Shown } from "./sections"
export type { Host } from "./text"

/** What a file is opened as; a PDF and a picture are read elsewhere. */
export type Opened = Imported | { kind: "pdf" } | { kind: "picture" }

const starts = (bytes: Uint8Array, ...with_: number[]) =>
  with_.every((byte, at) => bytes[at] === byte)

function isPicture(bytes: Uint8Array): boolean {
  const brand = ascii(bytes, 4, 12)
  return (
    starts(bytes, 0xff, 0xd8, 0xff) ||
    starts(bytes, 0x89, 0x50, 0x4e, 0x47) ||
    ascii(bytes, 0, 4) === "GIF8" ||
    (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") ||
    /^ftyp(?:heic|heix|hevc|mif1|msf1|avif|heim|heis)/.test(brand) ||
    starts(bytes, 0x49, 0x49, 0x2a, 0x00) ||
    starts(bytes, 0x4d, 0x4d, 0x00, 0x2a) ||
    ascii(bytes, 0, 2) === "BM"
  )
}

const extensionOf = (name: string) =>
  /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ""

function zipped(
  bytes: Uint8Array,
  name: string,
  host: Host,
  longest: number,
  pictures: Pictures
): Opened {
  const archive = new Archive(bytes)
  const type = archive.read("mimetype")
  const said = type === null ? "" : ascii(type).trim()
  let read: Read
  if (
    said === "application/epub+zip" ||
    archive.has("META-INF/container.xml")
  ) {
    read = readEpub(archive, host, pictures)
  } else if (
    archive.names.some((each) => /^word\/document\d*\.xml$/.test(each))
  ) {
    read = readDocx(archive, host, pictures)
  } else if (archive.has("ppt/presentation.xml")) {
    read = readPptx(archive, host, pictures)
  } else if (said.startsWith("application/vnd.oasis.opendocument.text")) {
    read = readOdf(archive, host, false, pictures)
  } else if (
    said.startsWith("application/vnd.oasis.opendocument.presentation")
  ) {
    read = readOdf(archive, host, true, pictures)
  } else if (
    archive.has("xl/workbook.xml") ||
    said.startsWith("application/vnd.oasis.opendocument.spreadsheet")
  ) {
    throw new ImportError("spreadsheet")
  } else if (
    archive.names.some((each) => /^Index\/Document\.iwa$/.test(each))
  ) {
    throw new ImportError("pages")
  } else {
    // A document zipped on its own, as FictionBook files are passed around.
    const files = archive.names.filter(
      (each) => !each.endsWith("/") && !/(?:^|\/)(?:\.|__MACOSX)/.test(each)
    )
    const [only] = files
    const inner = only === undefined ? null : archive.read(only)
    if (files.length === 1 && only !== undefined && inner !== null) {
      return open(inner, only, host, longest)
    }
    throw new ImportError(
      files.length > 0 &&
        files.every((each) => /\.(?:jpe?g|png|gif|webp)$/i.test(each))
        ? "comic"
        : "unknown"
    )
  }
  return assemble(read, name, longest, pictures)
}

/**
 * Opens a file. Throws an `ImportError` for one that cannot be opened, with
 * the reason in words for the reader. A document longer than `longest`
 * characters is opened as a book.
 */
export function open(
  bytes: Uint8Array,
  name: string,
  host: Host,
  longest = LONGEST_TEXT
): Opened {
  const pictures = new Pictures()
  // A PDF may have a little of something else before its first line.
  if (
    ascii(bytes, 0, 5) === "%PDF-" ||
    (!isText(bytes.subarray(0, 1024)) &&
      ascii(bytes, 0, 1024).includes("%PDF-"))
  ) {
    return { kind: "pdf" }
  }
  if (isPicture(bytes)) {
    return { kind: "picture" }
  }
  if (starts(bytes, 0x50, 0x4b, 0x03, 0x04)) {
    return zipped(bytes, name, host, longest, pictures)
  }
  if (ascii(bytes, 0, 5) === "{\\rtf") {
    return assemble(readRtf(bytes, host, pictures), name, longest, pictures)
  }
  if (starts(bytes, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) {
    const compound = new Compound(bytes)
    if (!compound.has("WordDocument")) {
      throw new ImportError(compound.has("Workbook") ? "spreadsheet" : "old")
    }
    return assemble(readDoc(compound, host), name, longest)
  }
  if (ascii(bytes, 0, 8) === "bplist00") {
    return assemble(
      readWebArchive(bytes, host, pictures),
      name,
      longest,
      pictures
    )
  }
  const palm = ascii(bytes, 60, 68)
  if (palm === "BOOKMOBI" || palm === "TEXtREAd") {
    return assemble(readMobi(bytes, host, pictures), name, longest, pictures)
  }
  if (!isText(bytes)) {
    throw new ImportError("unknown")
  }
  const extension = extensionOf(name)
  const start = ascii(bytes, 0, 4096)
  if (extension === "fb2" || /<FictionBook[\s>]/.test(start)) {
    return assemble(
      readFb2(decode(bytes, host), pictures),
      name,
      longest,
      pictures
    )
  }
  if (
    ["mhtml", "mht", "eml"].includes(extension) ||
    (!["md", "markdown", "txt"].includes(extension) && isMessage(start))
  ) {
    return assemble(readMessage(bytes, host, pictures), name, longest, pictures)
  }
  if (
    ["html", "htm", "xhtml", "xht"].includes(extension) ||
    /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[^]*?-->\s*)*<(?:!doctype\s+html|html[\s>])/i.test(
      start.replace(/^\u00ef\u00bb\u00bf/, "")
    )
  ) {
    const page = readHtml(
      decode(bytes, host),
      extension.startsWith("x") ? "xhtml" : "html",
      true,
      // Only the pictures written into the page itself: the others are
      // files beside it, or on a server, and are not asked for.
      written(pictures)
    )
    return assemble(
      {
        title: page.title,
        author: page.author,
        language: page.language,
        units: [{ title: null, depth: 0, blocks: page.blocks }],
      },
      name,
      longest,
      pictures
    )
  }
  const text = decode(bytes, host)
  if (["srt", "vtt"].includes(extension) || isSubtitles(text.slice(0, 400))) {
    return assemble(readSubtitles(text), name, longest)
  }
  return assembleText(text, name, longest)
}
