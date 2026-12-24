// The pictures of a document: kept as they are in the file, each under a
// name that the Markdown made of the document refers to it by.

import { ascii } from "./text"

export type Picture = {
  /** Its media type, such as image/jpeg. */
  type: string
  width: number
  height: number
  bytes: Uint8Array
}

type Told = { type: string; ending: string; width: number; height: number }

// What kind of picture bytes are, and its size, from how they start. Only
// kinds every browser and the iOS app can show.
function told(bytes: Uint8Array): Told | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 26) {
    return null
  }
  if (ascii(bytes, 1, 4) === "PNG") {
    return {
      type: "image/png",
      ending: "png",
      width: view.getUint32(16),
      height: view.getUint32(20),
    }
  }
  if (ascii(bytes, 0, 3) === "GIF") {
    return {
      type: "image/gif",
      ending: "gif",
      width: view.getUint16(6, true),
      height: view.getUint16(8, true),
    }
  }
  if (ascii(bytes, 0, 2) === "BM") {
    return {
      type: "image/bmp",
      ending: "bmp",
      width: view.getInt32(18, true),
      height: Math.abs(view.getInt32(22, true)),
    }
  }
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
    const kind = ascii(bytes, 12, 16)
    if (bytes.length < 30) {
      return null
    }
    const size =
      kind === "VP8X"
        ? {
            width: 1 + (view.getUint32(24, true) & 0xffffff),
            height: 1 + (view.getUint32(27, true) & 0xffffff),
          }
        : kind === "VP8L"
          ? {
              width: 1 + (view.getUint32(21, true) & 0x3fff),
              height: 1 + ((view.getUint32(21, true) >> 14) & 0x3fff),
            }
          : {
              width: view.getUint16(26, true) & 0x3fff,
              height: view.getUint16(28, true) & 0x3fff,
            }
    return { type: "image/webp", ending: "webp", ...size }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    // The size is in the frame header, after whatever comes before it.
    for (let at = 2; at + 9 < bytes.length;) {
      if (bytes[at] !== 0xff) {
        at++
        continue
      }
      const marker = bytes[at + 1]!
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      ) {
        return {
          type: "image/jpeg",
          ending: "jpg",
          width: view.getUint16(at + 7),
          height: view.getUint16(at + 5),
        }
      }
      // Markers that stand alone have no length after them.
      at +=
        marker === 0xff
          ? 1
          : marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)
            ? 2
            : 2 + view.getUint16(at + 2)
    }
  }
  return null
}

/** The pictures kept of a document as it is read. */
export class Pictures {
  readonly kept: Record<string, Picture> = {}
  #names = new Map<string, string | null>()
  #count = 0

  /**
   * Keeps a picture of the document. `key` is what the document calls it,
   * so that one used twice is kept once. Gives what Markdown writes as its
   * address, or null for what is no picture Reader shows, or too small to be
   * one, as a spacer is.
   */
  add(key: string, read: () => Uint8Array | null): string | null {
    let address = this.#names.get(key)
    if (address === undefined) {
      const bytes = read()
      const found = bytes === null ? null : told(bytes)
      if (
        bytes === null ||
        found === null ||
        found.width < 4 ||
        found.height < 4
      ) {
        address = null
      } else {
        const name = `${++this.#count}.${found.ending}`
        this.kept[name] = {
          type: found.type,
          width: found.width,
          height: found.height,
          bytes,
        }
        // With its size, so that its place on the page is known before it
        // is drawn.
        address = `picture:${name}#${found.width}x${found.height}`
      }
      this.#names.set(key, address)
    }
    return address
  }
}

const BASE64 =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

/** Bytes written as base64, with whatever else stands between ignored. */
export function fromBase64(text: string): Uint8Array {
  const out = new Uint8Array(Math.floor((text.length * 3) / 4))
  let length = 0
  let bits = 0
  let held = 0
  for (let at = 0; at < text.length; at++) {
    const value = BASE64.indexOf(text[at]!)
    if (value === -1) {
      continue
    }
    held = ((held << 6) | value) & 0xffffff
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[length++] = (held >> bits) & 0xff
    }
  }
  return out.subarray(0, length)
}

/** The bytes of a picture written into a page itself, as a `data:` address. */
export function fromDataAddress(src: string): Uint8Array | null {
  const found = /^data:image\/[\w.+-]+;base64,/i.exec(src)
  return found === null ? null : fromBase64(src.slice(found[0].length))
}
