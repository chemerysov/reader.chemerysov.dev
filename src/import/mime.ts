// Mail and what is saved like mail: an email (EML), and a web page saved as
// one file (MHTML), which is the page and its pictures as the parts of a
// message.

import { readHtml, written } from "./html"
import type { Block } from "./markdown"
import { Inline } from "./markdown"
import { fromBase64, type Pictures } from "./pictures"
import { ImportError } from "./problems"
import type { Read } from "./sections"
import { ascii, decode, type Host } from "./text"

type Part = {
  type: string
  charset: string | null
  /** The address it was saved from, and the name the page calls it by. */
  location: string | null
  id: string | null
  body: Uint8Array
}

function fromQuoted(text: string, underscores = false): Uint8Array {
  const out: number[] = []
  for (let at = 0; at < text.length; at++) {
    const mark = text[at]!
    if (mark === "=") {
      const hex = text.slice(at + 1, at + 3)
      if (/^[0-9a-f]{2}$/i.test(hex)) {
        out.push(Number.parseInt(hex, 16))
        at += 2
      } else if (hex.startsWith("\n")) {
        // A line that goes on.
        at += 1
      } else if (hex === "\r\n") {
        at += 2
      } else {
        out.push(0x3d)
      }
    } else {
      out.push(underscores && mark === "_" ? 0x20 : mark.charCodeAt(0) & 0xff)
    }
  }
  return new Uint8Array(out)
}

const latin = (text: string) =>
  Uint8Array.from(text, (mark) => mark.charCodeAt(0) & 0xff)

function headersOf(text: string): Map<string, string> {
  const headers = new Map<string, string>()
  // A header goes on over lines that start with white space.
  for (const line of text.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const colon = line.indexOf(":")
    if (colon > 0) {
      const name = line.slice(0, colon).trim().toLowerCase()
      if (!headers.has(name)) {
        headers.set(name, line.slice(colon + 1).trim())
      }
    }
  }
  return headers
}

const parameter = (header: string, name: string) =>
  new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]*))`, "i")
    .exec(header)
    ?.slice(1)
    .find((value) => value !== undefined) ?? null

function partsOf(text: string, into: Part[]): Map<string, string> {
  const split = /\r?\n\r?\n/.exec(text)
  const headers = headersOf(split === null ? text : text.slice(0, split.index))
  const body = split === null ? "" : text.slice(split.index + split[0].length)
  const type = headers.get("content-type") ?? "text/plain"
  const boundary = parameter(type, "boundary")
  if (/^multipart\//i.test(type) && boundary !== null) {
    const pieces = body.split(`--${boundary}`)
    // Before the first boundary and after the last is nothing to read.
    for (const piece of pieces.slice(1)) {
      if (!piece.startsWith("--")) {
        partsOf(piece.replace(/^\r?\n/, ""), into)
      }
    }
    return headers
  }
  const encoding = (
    headers.get("content-transfer-encoding") ?? ""
  ).toLowerCase()
  into.push({
    type: type.split(";", 1)[0]!.trim().toLowerCase(),
    charset: parameter(type, "charset"),
    location: headers.get("content-location") ?? null,
    id: headers.get("content-id")?.replace(/^<|>$/g, "") ?? null,
    body:
      encoding === "base64"
        ? fromBase64(body)
        : encoding === "quoted-printable"
          ? fromQuoted(body)
          : latin(body),
  })
  return headers
}

// A header's words, which may be written as =?charset?B?...?= .
function worded(header: string, host: Host): string {
  return header
    .replace(/(\?=)\s+(=\?)/g, "$1$2")
    .replace(
      /=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,
      (_, charset: string, kind: string, text: string) =>
        host.decode(
          kind.toLowerCase() === "b"
            ? fromBase64(text)
            : fromQuoted(text, true),
          charset,
          false
        ) ?? text
    )
}

/** Whether a file that is text opens as a message does. */
export function isMessage(start: string): boolean {
  return (
    /^(?:[\w-]+:[^\n]*\n(?:[ \t][^\n]*\n)*){2,}/.test(start) &&
    /^(?:MIME-Version|Content-Type|Received|From|Subject|Return-Path|Delivered-To):/im.test(
      start
    )
  )
}

export function readMessage(
  bytes: Uint8Array,
  host: Host,
  pictures: Pictures
): Read {
  const parts: Part[] = []
  const headers = partsOf(ascii(bytes), parts)
  const html = parts.find((part) => part.type === "text/html")
  const plain = parts.find((part) => part.type === "text/plain")
  const subject = worded(headers.get("subject") ?? "", host).trim()
  // A saved page says where it was saved from; a message does not.
  const saved =
    headers.has("snapshot-content-location") ||
    /multipart\/related/i.test(headers.get("content-type") ?? "")
  let blocks: Block[]
  let title: string | null = subject || null
  if (html !== undefined) {
    // The pictures of a saved page are parts of the message, each under the
    // address the page names.
    const page = readHtml(
      decode(html.body, host, html.charset),
      "html",
      saved,
      (src) => {
        if (src.startsWith("data:")) {
          return written(pictures)(src)
        }
        const part = parts.find(
          (each) =>
            each.type.startsWith("image/") &&
            (each.location === src || `cid:${each.id}` === src)
        )
        return part === undefined ? null : pictures.add(src, () => part.body)
      }
    )
    blocks = page.blocks
    title = saved ? (page.title ?? title) : title
  } else if (plain !== undefined) {
    blocks = paragraphs(decode(plain.body, host, plain.charset))
  } else {
    throw new ImportError("empty")
  }
  if (!saved) {
    const from = worded(headers.get("from") ?? "", host)
      .replace(/<[^>]*>/g, "")
      .replace(/"/g, "")
      .trim()
    const lead: Block[] = []
    if (subject !== "") {
      lead.push({ kind: "heading", depth: 1, text: plainly(subject) })
    }
    if (from !== "") {
      lead.push({ kind: "paragraph", text: plainly(`From ${from}`) })
    }
    blocks = [...lead, ...blocks]
  }
  return {
    title,
    author: null,
    language: null,
    units: [{ title: null, depth: 0, blocks }],
  }
}

function plainly(text: string): string {
  const inline = new Inline()
  inline.add(text)
  return inline.write()
}

/**
 * Plain text as paragraphs. Lines cut at a fixed width, as mail cuts them,
 * are put together again.
 */
export function paragraphs(text: string): Block[] {
  const blocks: Block[] = []
  for (const piece of text.split(/\n[ \t]*\n/)) {
    const lines = piece.split("\n").map((line) => line.trim())
    const wrapped = lines.slice(0, -1).filter((line) => line.length >= 55)
    const inline = new Inline()
    if (lines.length > 2 && wrapped.length >= (lines.length - 1) * 0.6) {
      inline.add(lines.join(" "))
    } else {
      lines.forEach((line, index) => {
        if (index > 0) {
          inline.break()
        }
        inline.add(line)
      })
    }
    if (!inline.empty) {
      blocks.push({ kind: "paragraph", text: inline.write() })
    }
  }
  return blocks
}
