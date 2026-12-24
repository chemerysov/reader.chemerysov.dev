// Word's format before 2007: a file of streams, the text in pieces that a
// table lists. Only the words are read, as paragraphs and tables.

import { tabled } from "./html"
import type { Block } from "./markdown"
import { Inline } from "./markdown"
import { ImportError } from "./problems"
import type { Read } from "./sections"
import type { Host } from "./text"

const FREE = 0xfffffffa

/** The streams of a compound file, by name. */
export class Compound {
  #bytes: Uint8Array
  #view: DataView
  #sector: number
  #mini: number
  #cutoff: number
  #fat: number[] = []
  #miniFat: number[] = []
  #miniStream: Uint8Array = new Uint8Array(0)
  #entries = new Map<string, { start: number; size: number }>()

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.#sector = 1 << this.#u16(30)
    this.#mini = 1 << this.#u16(32)
    this.#cutoff = this.#u32(56)
    // The sectors that hold the table of sectors: 109 named in the header,
    // the rest in a chain of their own.
    const tables: number[] = []
    for (let index = 0; index < 109; index++) {
      tables.push(this.#u32(76 + index * 4))
    }
    const each = this.#sector / 4
    for (
      let next = this.#u32(68), guard = 0;
      next < FREE && guard < 4096;
      guard++
    ) {
      const at = this.#at(next)
      for (let index = 0; index < each - 1; index++) {
        tables.push(this.#u32(at + index * 4))
      }
      next = this.#u32(at + (each - 1) * 4)
    }
    for (const table of tables) {
      if (table < FREE) {
        const at = this.#at(table)
        for (let index = 0; index < each; index++) {
          this.#fat.push(this.#u32(at + index * 4))
        }
      }
    }
    const directory = this.#chain(this.#u32(48), this.#fat, this.#sector, (s) =>
      this.#at(s)
    )
    const view = new DataView(
      directory.buffer,
      directory.byteOffset,
      directory.byteLength
    )
    for (let at = 0; at + 128 <= directory.length; at += 128) {
      const type = directory[at + 66]!
      const length = Math.max(0, view.getUint16(at + 64, true) - 2)
      let name = ""
      for (let index = 0; index < length; index += 2) {
        name += String.fromCharCode(view.getUint16(at + index, true))
      }
      const entry = {
        start: view.getUint32(at + 116, true),
        size: view.getUint32(at + 120, true),
      }
      if (type === 5) {
        this.#miniStream = this.#chain(
          entry.start,
          this.#fat,
          this.#sector,
          (s) => this.#at(s)
        ).subarray(0, entry.size)
        const miniFat = this.#chain(
          this.#u32(60),
          this.#fat,
          this.#sector,
          (s) => this.#at(s)
        )
        const table = new DataView(
          miniFat.buffer,
          miniFat.byteOffset,
          miniFat.byteLength
        )
        for (let index = 0; index + 4 <= miniFat.length; index += 4) {
          this.#miniFat.push(table.getUint32(index, true))
        }
      } else if (type === 2) {
        this.#entries.set(name, entry)
      }
    }
  }

  #u16(at: number) {
    return at + 2 <= this.#bytes.length ? this.#view.getUint16(at, true) : 0
  }

  #u32(at: number) {
    return at + 4 <= this.#bytes.length ? this.#view.getUint32(at, true) : 0
  }

  #at(sector: number) {
    return (sector + 1) * this.#sector
  }

  #chain(
    start: number,
    table: number[],
    size: number,
    at: (sector: number) => number,
    from: Uint8Array = this.#bytes
  ): Uint8Array {
    const sectors: number[] = []
    for (
      let next = start;
      next < FREE && sectors.length <= table.length;
      next = table[next] ?? FREE
    ) {
      sectors.push(next)
    }
    const out = new Uint8Array(sectors.length * size)
    sectors.forEach((sector, index) => {
      const part = from.subarray(at(sector), at(sector) + size)
      out.set(part, index * size)
    })
    return out
  }

  has(name: string) {
    return this.#entries.has(name)
  }

  read(name: string): Uint8Array | null {
    const entry = this.#entries.get(name)
    if (entry === undefined) {
      return null
    }
    const whole =
      entry.size < this.#cutoff
        ? this.#chain(
            entry.start,
            this.#miniFat,
            this.#mini,
            (sector) => sector * this.#mini,
            this.#miniStream
          )
        : this.#chain(entry.start, this.#fat, this.#sector, (s) => this.#at(s))
    return whole.subarray(0, entry.size)
  }
}

// The marks Word keeps in its text: of pictures, notes and drawn things,
// which are left out, of a hyphen that does not break, and of a line's end.
/* oxlint-disable no-control-regex -- The format's own marks are control characters. */
const UNSAID = /[\u0001\u0002\u0005\u0008\u001f]/g
const HYPHEN = /\u001e/g
const ENDS = /(?<=[\r\u0007\u000c])/
const END = /[\r\u0007\u000c]$/
/* oxlint-enable no-control-regex */

function paragraph(words: string): Block | null {
  const inline = new Inline()
  words
    .replace(UNSAID, "")
    .replace(HYPHEN, "-")
    .split("\u000b")
    .forEach((part, index) => {
      if (index > 0) {
        inline.break()
      }
      inline.add(part)
    })
  return inline.empty ? null : { kind: "paragraph", text: inline.write() }
}

export function readDoc(compound: Compound, host: Host): Read {
  const main = compound.read("WordDocument")
  if (main === null || main.length < 0x1aa) {
    throw new ImportError("broken")
  }
  const view = new DataView(main.buffer, main.byteOffset, main.byteLength)
  const flags = view.getUint16(0x0a, true)
  if ((flags & 0x0100) !== 0) {
    throw new ImportError("password")
  }
  const table = compound.read((flags & 0x0200) !== 0 ? "1Table" : "0Table")
  if (table === null) {
    throw new ImportError("broken")
  }
  // The text of the document itself; its notes and headers follow it.
  const length = view.getUint32(0x4c, true)
  const start = view.getUint32(0x1a2, true)
  const end = start + view.getUint32(0x1a6, true)
  const pieces = new DataView(table.buffer, table.byteOffset, table.byteLength)
  let text = ""
  for (let at = start; at < end && at < table.length;) {
    const kind = table[at]!
    if (kind === 1) {
      at += 3 + pieces.getUint16(at + 1, true)
    } else if (kind === 2) {
      const size = pieces.getUint32(at + 1, true)
      const count = (size - 4) / 12
      const places = at + 5
      for (let index = 0; index < count; index++) {
        const from = pieces.getUint32(places + index * 4, true)
        const to = pieces.getUint32(places + (index + 1) * 4, true)
        const where = pieces.getUint32(
          places + (count + 1) * 4 + index * 8 + 2,
          true
        )
        const offset = where & 0x3fffffff
        // A piece is one byte a letter, or two.
        text +=
          (where & 0x40000000) !== 0
            ? (host.decode(
                main.subarray(offset / 2, offset / 2 + (to - from)),
                "windows-1252",
                false
              ) ?? "")
            : (host.decode(
                main.subarray(offset, offset + (to - from) * 2),
                "utf-16le",
                false
              ) ?? "")
      }
      break
    } else {
      break
    }
  }
  text = text.slice(0, length)
  // A field is its instructions, a separator and what it shows.
  let shown = ""
  let instructions = 0
  for (const mark of text) {
    if (mark === "\u0013") {
      instructions++
    } else if (mark === "\u0014") {
      instructions = Math.max(0, instructions - 1)
    } else if (mark === "\u0015") {
      // One with no separator shows nothing.
    } else if (instructions === 0) {
      shown += mark
    }
  }
  const blocks: Block[] = []
  let rows: Block[][][] = []
  let row: Block[][] = []
  const endTable = () => {
    if (rows.length > 0) {
      blocks.push(...tabled(rows))
      rows = []
    }
  }
  // A cell ends with its own mark, and a row with one more.
  for (const part of shown.split(ENDS)) {
    const mark = part.at(-1)
    const block = paragraph(part.replace(END, ""))
    if (mark === "\u0007") {
      if (block === null && row.length > 0) {
        rows.push(row)
        row = []
      } else {
        row.push(block === null ? [] : [block])
      }
    } else {
      if (row.length > 0) {
        rows.push(row)
        row = []
      }
      endTable()
      if (block !== null) {
        blocks.push(block)
      }
    }
  }
  if (row.length > 0) {
    rows.push(row)
  }
  endTable()
  return {
    title: null,
    author: null,
    language: null,
    units: [{ title: null, depth: 0, blocks }],
  }
}
