// Safari's web archive: a binary property list that holds the page's HTML
// and what the page loaded.

import { readHtml, written } from "./html"
import type { Pictures } from "./pictures"
import { ImportError } from "./problems"
import type { Read } from "./sections"
import { ascii, decode, type Host } from "./text"

type Value = string | number | Uint8Array | Value[] | Map<string, Value> | null

// Just what an archive needs of the format: numbers, strings, data, lists
// and dictionaries.
function plist(bytes: Uint8Array): Value {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const trailer = bytes.length - 32
  const offsetSize = bytes[trailer + 6]!
  const refSize = bytes[trailer + 7]!
  const count = view.getUint32(trailer + 12)
  const top = view.getUint32(trailer + 20)
  const table = view.getUint32(trailer + 28)
  const sized = (at: number, size: number) => {
    let value = 0
    for (let index = 0; index < size; index++) {
      value = value * 256 + bytes[at + index]!
    }
    return value
  }
  const read = (index: number, depth: number): Value => {
    if (index >= count || depth > 64) {
      return null
    }
    let at = sized(table + index * offsetSize, offsetSize)
    const marker = bytes[at++]!
    const kind = marker >> 4
    let length = marker & 0x0f
    if (kind === 1) {
      return sized(at, 1 << length)
    }
    // A length that does not fit the marker follows it as a number.
    if (length === 0x0f && kind >= 4) {
      const size = 1 << (bytes[at]! & 0x0f)
      length = sized(at + 1, size)
      at += 1 + size
    }
    switch (kind) {
      case 4:
        return bytes.subarray(at, at + length)
      case 5:
        return ascii(bytes, at, at + length)
      case 6: {
        let text = ""
        for (let unit = 0; unit < length; unit++) {
          text += String.fromCharCode(view.getUint16(at + unit * 2))
        }
        return text
      }
      case 10:
        return Array.from({ length }, (_, item) =>
          read(sized(at + item * refSize, refSize), depth + 1)
        )
      case 13: {
        const entries = new Map<string, Value>()
        for (let item = 0; item < length; item++) {
          const key = read(sized(at + item * refSize, refSize), depth + 1)
          if (typeof key === "string") {
            entries.set(
              key,
              read(sized(at + (length + item) * refSize, refSize), depth + 1)
            )
          }
        }
        return entries
      }
      default:
        return null
    }
  }
  return read(top, 0)
}

export function readWebArchive(
  bytes: Uint8Array,
  host: Host,
  pictures: Pictures
): Read {
  const root = plist(bytes)
  const main = root instanceof Map ? root.get("WebMainResource") : null
  const data = main instanceof Map ? main.get("WebResourceData") : null
  if (!(main instanceof Map) || !(data instanceof Uint8Array)) {
    throw new ImportError("broken")
  }
  const encoding = main.get("WebResourceTextEncodingName")
  // What the page loaded is kept beside it, each under its address.
  const loaded = root instanceof Map ? root.get("WebSubresources") : null
  const page = readHtml(
    decode(data, host, typeof encoding === "string" ? encoding : null),
    "html",
    true,
    (src) => {
      if (src.startsWith("data:")) {
        return written(pictures)(src)
      }
      // The page may name a picture from where it is; the archive names it
      // in full.
      const name = src.replace(/^(?:\.\.?\/)+/, "")
      for (const each of Array.isArray(loaded) ? loaded : []) {
        const url = each instanceof Map ? each.get("WebResourceURL") : null
        const held = each instanceof Map ? each.get("WebResourceData") : null
        if (
          typeof url === "string" &&
          held instanceof Uint8Array &&
          (url === src || url.endsWith(`/${name}`))
        ) {
          return pictures.add(url, () => held)
        }
      }
      return null
    }
  )
  return {
    title: page.title,
    author: page.author,
    language: page.language,
    units: [{ title: null, depth: 0, blocks: page.blocks }],
  }
}
