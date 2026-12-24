// Kindle's formats: MOBI, and KF8 (AZW3), which is a MOBI of another
// version. Both are a Palm database whose first records hold the book as
// compressed HTML.

import { sorted } from "../lib/sorted"
import { convert } from "./html"
import type { Block } from "./markdown"
import { parse } from "./markup"
import type { Pictures } from "./pictures"
import { ImportError } from "./problems"
import type { Read, Unit } from "./sections"
import { ascii, decode, type Host } from "./text"

class Bytes {
  readonly bytes: Uint8Array
  #view: DataView

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  get length() {
    return this.bytes.length
  }

  u16(at: number): number {
    return at + 2 <= this.length ? this.#view.getUint16(at) : 0
  }

  u32(at: number): number {
    return at + 4 <= this.length ? this.#view.getUint32(at) : 0
  }

  tag(at: number, length = 4): string {
    return ascii(this.bytes, at, at + length)
  }
}

// PalmDOC's compression: bytes that stand for themselves, pairs that repeat
// what was written a little earlier, and bytes that are a space and a letter.
function expand(packed: Uint8Array): Uint8Array {
  let out = new Uint8Array(packed.length * 4 + 16)
  let length = 0
  const room = (more: number) => {
    if (length + more > out.length) {
      const larger = new Uint8Array((length + more) * 2)
      larger.set(out.subarray(0, length))
      out = larger
    }
  }
  for (let at = 0; at < packed.length;) {
    const byte = packed[at++]!
    if (byte >= 1 && byte <= 8) {
      room(byte)
      for (let count = 0; count < byte && at < packed.length; count++) {
        out[length++] = packed[at++]!
      }
    } else if (byte < 0x80) {
      room(1)
      out[length++] = byte
    } else if (byte < 0xc0) {
      const pair = ((byte << 8) | (packed[at++] ?? 0)) & 0x3fff
      const back = pair >> 3
      const count = (pair & 7) + 3
      room(count)
      if (back > 0 && back <= length) {
        for (let copied = 0; copied < count; copied++, length++) {
          out[length] = out[length - back]!
        }
      }
    } else {
      room(2)
      out[length++] = 0x20
      out[length++] = byte ^ 0x80
    }
  }
  return out.subarray(0, length)
}

// The other compression, of books sold by Amazon: Huffman codes that stand
// for phrases of a dictionary, which may themselves be written in codes.
class Phrases {
  // For the first byte of a code: its length, whether that is certain, and
  // the greatest code of that length.
  #first: { length: number; sure: boolean; greatest: number }[] = []
  #least: number[] = [0]
  #greatest: number[] = [0]
  #phrases: { bytes: Uint8Array; plain: boolean }[] = []

  constructor(huff: Uint8Array, dictionaries: Uint8Array[]) {
    const table = new Bytes(huff)
    if (table.tag(0) !== "HUFF") {
      throw new ImportError("broken")
    }
    const firsts = table.u32(8)
    const lengths = table.u32(12)
    for (let index = 0; index < 256; index++) {
      const entry = table.u32(firsts + index * 4)
      const length = entry & 0x1f
      this.#first.push({
        length,
        sure: (entry & 0x80) !== 0,
        greatest: ((entry >>> 8) + 1) * 2 ** (32 - length) - 1,
      })
    }
    for (let length = 1; length <= 32; length++) {
      const at = lengths + (length - 1) * 8
      this.#least.push(table.u32(at) * 2 ** (32 - length))
      this.#greatest.push((table.u32(at + 4) + 1) * 2 ** (32 - length) - 1)
    }
    for (const each of dictionaries) {
      const dictionary = new Bytes(each)
      if (dictionary.tag(0) !== "CDIC") {
        throw new ImportError("broken")
      }
      const count = Math.min(
        2 ** dictionary.u32(12),
        dictionary.u32(8) - this.#phrases.length
      )
      for (let index = 0; index < count; index++) {
        const at = 16 + dictionary.u16(16 + index * 2)
        const size = dictionary.u16(at)
        this.#phrases.push({
          bytes: each.subarray(at + 2, at + 2 + (size & 0x7fff)),
          plain: (size & 0x8000) !== 0,
        })
      }
    }
  }

  expand(packed: Uint8Array, depth = 0): Uint8Array {
    const parts: Uint8Array[] = []
    let total = 0
    const end = packed.length * 8
    for (let bit = 0; ;) {
      // The 32 bits from here on, as a number.
      const at = bit >> 3
      const shift = bit & 7
      let code = 0
      for (let index = 0; index < 5; index++) {
        code = code * 256 + (packed[at + index] ?? 0)
      }
      code = Math.floor(code / 2 ** (8 - shift)) % 2 ** 32
      let { length, greatest } = this.#first[Math.floor(code / 2 ** 24)]!
      if (length === 0) {
        break
      }
      if (!this.#first[Math.floor(code / 2 ** 24)]!.sure) {
        while (length < 32 && code < this.#least[length]!) {
          length++
        }
        greatest = this.#greatest[length]!
      }
      bit += length
      if (bit > end) {
        break
      }
      const phrase =
        this.#phrases[Math.floor((greatest - code) / 2 ** (32 - length))]
      if (phrase === undefined) {
        break
      }
      if (!phrase.plain && depth < 32) {
        phrase.bytes = this.expand(phrase.bytes, depth + 1)
        phrase.plain = true
      }
      parts.push(phrase.bytes)
      total += phrase.bytes.length
    }
    const out = new Uint8Array(total)
    let filled = 0
    for (const part of parts) {
      out.set(part, filled)
      filled += part.length
    }
    return out
  }
}

// How many bytes at the end of a text record are not text.
function trailing(record: Uint8Array, flags: number): number {
  let extra = 0
  for (let bits = flags >> 1; bits > 0; bits >>= 1) {
    if ((bits & 1) === 1) {
      // A number written backwards from the end, seven bits a byte.
      let size = 0
      let shift = 0
      for (
        let at = record.length - extra - 1;
        at >= 0 && shift < 28;
        at--, shift += 7
      ) {
        const byte = record[at]!
        size |= (byte & 0x7f) << shift
        if ((byte & 0x80) !== 0) {
          break
        }
      }
      extra += size
    }
  }
  if ((flags & 1) === 1) {
    extra += ((record[record.length - extra - 1] ?? 0) & 3) + 1
  }
  return Math.min(extra, record.length)
}

// A number of seven bits a byte, the last byte marked.
function varied(
  bytes: Uint8Array,
  at: number
): { value: number; next: number } {
  let value = 0
  let next = at
  while (next < bytes.length) {
    const byte = bytes[next++]!
    value = value * 128 + (byte & 0x7f)
    if ((byte & 0x80) !== 0) {
      break
    }
  }
  return { value, next }
}

type Entry = { title: string; at: number; depth: number }

/**
 * The book's table of contents, which is one of its indexes: records of
 * entries, each a set of tagged numbers, with the titles in records after
 * them. Tag 1 is where in the text the entry starts, 3 where its title is,
 * 4 how deep it is.
 */
function contents(
  record: (index: number) => Uint8Array,
  index: number,
  text: (bytes: Uint8Array) => string
): Entry[] {
  const main = new Bytes(record(index))
  if (main.tag(0) !== "INDX") {
    return []
  }
  const records = main.u32(24)
  const titles = new Map<number, string>()
  for (let extra = 0; extra < main.u32(52); extra++) {
    const bytes = record(index + records + 1 + extra)
    for (let at = 0; at < bytes.length && bytes[at] !== 0;) {
      const length = varied(bytes, at)
      titles.set(
        extra * 0x10000 + at,
        text(bytes.subarray(length.next, length.next + length.value))
      )
      at = length.next + length.value
    }
  }
  const tagged = main.u32(4)
  if (main.tag(tagged) !== "TAGX") {
    return []
  }
  const controls = main.u32(tagged + 8)
  const tags: { tag: number; values: number; mask: number; end: boolean }[] = []
  for (let at = tagged + 12; at < tagged + main.u32(tagged + 4); at += 4) {
    tags.push({
      tag: main.bytes[at]!,
      values: main.bytes[at + 1]!,
      mask: main.bytes[at + 2]!,
      end: main.bytes[at + 3] === 1,
    })
  }
  const entries: Entry[] = []
  for (let each = 1; each <= records; each++) {
    const data = new Bytes(record(index + each))
    if (data.tag(0) !== "INDX") {
      continue
    }
    const table = data.u32(20)
    const count = data.u32(24)
    for (let entry = 0; entry < count; entry++) {
      const start = data.u16(table + 4 + entry * 2)
      const end =
        entry + 1 < count ? data.u16(table + 4 + (entry + 1) * 2) : table
      // Past the entry's own name: its control bytes, then its numbers.
      const control = start + 1 + data.bytes[start]!
      let at = control + controls
      let byte = 0
      const found = new Map<number, number[]>()
      const wanted: {
        tag: number
        count: number | null
        size: number
        values: number
      }[] = []
      for (const { tag, values, mask, end: last } of tags) {
        if (last) {
          byte++
          continue
        }
        let value = data.bytes[control + byte]! & mask
        if (value === 0) {
          continue
        }
        if (value === mask && (mask & (mask - 1)) !== 0) {
          // How many bytes of numbers there are, rather than how many.
          const size = varied(data.bytes, at)
          at = size.next
          wanted.push({ tag, count: null, size: size.value, values })
        } else {
          for (let shifted = mask; (shifted & 1) === 0; shifted >>= 1) {
            value >>= 1
          }
          wanted.push({ tag, count: value, size: 0, values })
        }
      }
      for (const { tag, count: times, size, values } of wanted) {
        const numbers: number[] = []
        if (times !== null) {
          for (let read = 0; read < times * values && at < end; read++) {
            const number = varied(data.bytes, at)
            at = number.next
            numbers.push(number.value)
          }
        } else {
          for (const stop = at + size; at < stop;) {
            const number = varied(data.bytes, at)
            at = number.next
            numbers.push(number.value)
          }
        }
        found.set(tag, numbers)
      }
      const where = found.get(1)?.[0]
      const title = titles.get(found.get(3)?.[0] ?? -1)
      if (where !== undefined && title !== undefined) {
        entries.push({ title, at: where, depth: found.get(4)?.[0] ?? 0 })
      }
    }
  }
  return entries
}

type Book = {
  /** The record its header is in. */
  first: number
  header: Bytes
  version: number
}

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUV"

export function readMobi(
  bytes: Uint8Array,
  host: Host,
  pictures: Pictures
): Read {
  const file = new Bytes(bytes)
  const count = file.u16(76)
  const record = (index: number): Uint8Array => {
    if (index < 0 || index >= count) {
      return new Uint8Array(0)
    }
    const start = file.u32(78 + index * 8)
    const end =
      index + 1 < count ? file.u32(78 + (index + 1) * 8) : bytes.length
    return bytes.subarray(start, Math.max(start, end))
  }
  const book = (first: number): Book => {
    const header = new Bytes(record(first))
    return { first, header, version: header.u32(36) }
  }
  let chosen = book(0)
  if (chosen.header.length < 16) {
    throw new ImportError("broken")
  }
  const plain = file.tag(60, 8) === "TEXtREAd"
  const noted = new Map<number, Uint8Array>()
  const notes = (of: Book) => {
    noted.clear()
    const length = of.header.u32(20)
    const start = 16 + length
    if (
      plain ||
      (of.header.u32(128) & 0x40) === 0 ||
      of.header.tag(start) !== "EXTH"
    ) {
      return
    }
    let at = start + 12
    for (let left = of.header.u32(start + 8); left > 0; left--) {
      const size = of.header.u32(at + 4)
      if (size < 8) {
        break
      }
      noted.set(of.header.u32(at), of.header.bytes.subarray(at + 8, at + size))
      at += size
    }
  }
  notes(chosen)
  // A file of both kinds holds the newer one after a boundary, and that is
  // the one read.
  const boundary = noted.get(121)
  if (!plain && chosen.version !== 8 && boundary?.length === 4) {
    const at = new Bytes(boundary).u32(0)
    if (at > 0 && at < count && new Bytes(record(at)).tag(16) === "MOBI") {
      chosen = book(at)
      notes(chosen)
    }
  }
  const { header, first } = chosen
  const compression = header.u16(0)
  if (header.u16(12) !== 0) {
    throw new ImportError("locked")
  }
  if (compression !== 1 && compression !== 2 && compression !== 17480) {
    throw new ImportError("old")
  }
  const phrases =
    compression === 17480
      ? new Phrases(
          record(first + header.u32(112)),
          Array.from({ length: Math.max(0, header.u32(116) - 1) }, (_, index) =>
            record(first + header.u32(112) + 1 + index)
          )
        )
      : null
  const mobiLength = plain ? 0 : header.u32(20)
  const flags =
    !plain && mobiLength >= 228 && chosen.version >= 5 ? header.u16(242) : 0
  const pieces: Uint8Array[] = []
  let total = 0
  for (let index = 1; index <= header.u16(8); index++) {
    const whole = record(first + index)
    const text = whole.subarray(0, whole.length - trailing(whole, flags))
    const piece =
      phrases !== null
        ? phrases.expand(text)
        : compression === 2
          ? expand(text)
          : text
    pieces.push(piece)
    total += piece.length
  }
  let raw = new Uint8Array(total)
  let at = 0
  for (const piece of pieces) {
    raw.set(piece, at)
    at += piece.length
  }
  const encoding = !plain && header.u32(28) === 65001 ? "utf-8" : "windows-1252"
  const said = (key: number) => {
    const value = noted.get(key)
    return value === undefined
      ? null
      : (host.decode(value, encoding, false)?.trim() ?? null) || null
  }
  const named = plain
    ? ascii(bytes, 0, 32).replace(/\0.*$/, "").replace(/_/g, " ")
    : host.decode(
        header.bytes.subarray(header.u32(84), header.u32(84) + header.u32(88)),
        encoding,
        false
      )
  const about = {
    title: said(503) ?? (named?.trim() || null),
    author: said(100),
    language: said(524),
  }
  if (plain) {
    const text = decode(raw, host, encoding)
    return {
      ...about,
      units: [
        {
          title: null,
          depth: 0,
          blocks: text
            .split(/\n\s*\n/)
            .map((each): Block => ({ kind: "paragraph", text: each.trim() }))
            .filter((each) => each.kind === "paragraph" && each.text !== ""),
        },
      ],
    }
  }
  if (chosen.version === 8) {
    // The newer kind keeps its styles after its pages; a table says where
    // the pages end.
    const table = new Bytes(record(first + header.u32(192)))
    if (table.tag(0) === "FDST" && table.u32(8) > 0) {
      raw = raw.subarray(table.u32(12), table.u32(16))
    }
  }
  // A byte a letter, so that a place in it is a place in the bytes.
  const marks = ascii(raw)
  const listed =
    header.u32(244) === 0xffffffff || mobiLength < 232
      ? []
      : contents(
          (index) => record(first + index),
          header.u32(244),
          (title) => host.decode(title, encoding, false) ?? ""
        )
  // The text is cut where a page of the book starts and where an entry of
  // its contents does. The newer kind writes each page as its frame, closed,
  // and then what goes into the frame; the older marks where a page ends.
  const starts = new Map<number, Entry | null>([[0, null]])
  const page = chosen.version === 8 ? /<html[\s>]/gi : /<mbp:pagebreak\s*\/?>/gi
  for (const found of marks.matchAll(page)) {
    starts.set(found.index, null)
  }
  for (const entry of listed) {
    // Not inside a tag.
    let cut = Math.min(entry.at, marks.length)
    const open = marks.lastIndexOf("<", cut)
    if (open !== -1 && open > marks.lastIndexOf(">", cut - 1) && open < cut) {
      cut = open
    }
    if (starts.get(cut) == null) {
      starts.set(cut, entry)
    }
  }
  // Pictures are records of their own after the text, named by their place
  // among them from one: in decimal in the older kind, in the newer in
  // digits up to V.
  // A file of both kinds keeps its pictures once, before the newer part,
  // where the older part's header says.
  const resources = (first > 0 ? book(0).header : header).u32(108)
  const pictured = (src: string): string | null => {
    const newer = /^kindle:embed:([0-9A-V]+)/.exec(src)?.[1]
    const older = /^recindex:(\d+)/.exec(src)?.[1]
    let number = older === undefined ? 0 : Number(older)
    for (const digit of newer ?? "") {
      number = number * 32 + DIGITS.indexOf(digit)
    }
    if (number < 1 || resources === 0xffffffff) {
      return null
    }
    const held = resources + number - 1
    return pictures.add(`record ${held}`, () => record(held))
  }
  const places = sorted(starts.keys(), (a, b) => a - b)
  const units: Unit[] = []
  places.forEach((place, index) => {
    const source = (
      host.decode(
        raw.subarray(place, places[index + 1] ?? raw.length),
        encoding,
        false
      ) ?? ""
    )
      .replace(/<\?xml[^>]*\?>/g, "")
      .replace(/<\/(?:body|html)\s*>/gi, "")
    const { blocks } = convert(parse(source, "xhtml"), false, pictured)
    if (blocks.length === 0) {
      return
    }
    const entry = starts.get(place) ?? null
    const last = units.at(-1)
    if (entry !== null) {
      units.push({ title: entry.title, depth: entry.depth, blocks })
    } else if (
      last !== undefined &&
      listed.length > 0 &&
      blocks[0]!.kind !== "heading"
    ) {
      // A page the contents do not name goes on from the one before.
      last.blocks.push(...blocks)
    } else {
      units.push({ title: null, depth: 0, blocks })
    }
  })
  if (units.length === 0) {
    throw new ImportError("empty")
  }
  return { ...about, units }
}
