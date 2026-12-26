// Rich Text Format: text between control words, in groups that each keep
// their own formatting.

import { tabled } from "./html"
import { type Item, nested } from "./lists"
import { type Block, Inline } from "./markdown"
import { markOf, noted } from "./notes"
import type { Pictures } from "./pictures"
import type { Read } from "./sections"
import { ascii, type Host } from "./text"

function fromHex(hex: string): Uint8Array {
  const digits = hex.replace(/[^0-9a-fA-F]/g, "")
  const out = new Uint8Array(digits.length >> 1)
  for (let at = 0; at < out.length; at++) {
    out[at] = Number.parseInt(digits.slice(at * 2, at * 2 + 2), 16)
  }
  return out
}

// The Windows code page of each character set a font may name.
const CHARSETS: Record<number, number> = {
  0: 1252,
  77: 10000,
  128: 932,
  129: 949,
  134: 936,
  136: 950,
  161: 1253,
  162: 1254,
  163: 1258,
  177: 1255,
  178: 1256,
  186: 1257,
  204: 1251,
  222: 874,
  238: 1250,
}

const SIGNS: Record<string, string> = {
  bullet: "•",
  emdash: "—",
  emspace: " ",
  endash: "–",
  enspace: " ",
  ldblquote: "“",
  lquote: "‘",
  rdblquote: "”",
  rquote: "’",
  tab: " ",
}

// Groups that hold something other than the document's text.
const APART = new Set([
  "colortbl",
  "comment",
  "datastore",
  "filetbl",
  "footer",
  "footerf",
  "footerl",
  "footerr",
  "ftnsep",
  "generator",
  "header",
  "headerf",
  "headerl",
  "headerr",
  "listoverridetable",
  "listtable",
  "nonshppict",
  "object",
  "pn",
  "revtbl",
  "rsidtbl",
  "shppict",
  "themedata",
  "xmlnstbl",
])

type Into =
  | "text"
  | "skip"
  | "fonts"
  | "styles"
  | "title"
  | "author"
  | "instruction"
  | "marker"
  | "picture"
  | "note"

type State = {
  into: Into
  bold: boolean
  italic: boolean
  strike: boolean
  hidden: boolean
  font: number | null
  href: string | null
  /** How many characters stand in for each Unicode one, to be passed over. */
  stand: number
}

function encodingOf(page: number): string {
  if (page === 932) {
    return "shift_jis"
  }
  if (page === 936) {
    return "gbk"
  }
  if (page === 949) {
    return "euc-kr"
  }
  if (page === 950) {
    return "big5"
  }
  if (page === 10000) {
    return "macintosh"
  }
  return `windows-${page}`
}

export function readRtf(
  bytes: Uint8Array,
  host: Host,
  pictures: Pictures
): Read {
  const source = ascii(bytes)
  const out: Block[] = []
  let items: Item[] = []
  let rows: Block[][][] = []
  let row: Block[][] = []
  let cell: Block[] = []
  let inline = new Inline()
  let page = 1252
  const fonts = new Map<number, number>()
  const styles = new Map<number, string>()
  let title = ""
  let author = ""
  let instruction = ""
  let link: string | null = null
  let marker = ""
  // A picture being read: its bytes in hexadecimal, when it is of a kind
  // that can be shown.
  let picture = { hex: "", shown: false }
  let drawn = 0
  // The note being read, and those set in the paragraph or table.
  let note = new Inline()
  const waiting: Block[] = []
  let noteCount = 0
  // What the paragraph being read is.
  let paragraph = {
    style: null as number | null,
    outline: null as number | null,
    listed: false,
    level: 0,
    marker: null as string | null,
    table: false,
  }
  let around = paragraph
  // The style or font a group of the two tables is about, and its name.
  let entry = { number: null as number | null, name: "" }
  let state: State = {
    into: "text",
    bold: false,
    italic: false,
    strike: false,
    hidden: false,
    font: null,
    href: null,
    stand: 1,
  }
  const stack: State[] = []
  // Bytes waiting to be read in the code page of the font they are in.
  let pending: number[] = []
  let pendingPage = page
  let skip = 0

  const settle = () => {
    if (pending.length > 0) {
      const text =
        host.decode(new Uint8Array(pending), encodingOf(pendingPage), false) ??
        host.decode(new Uint8Array(pending), "windows-1252", false) ??
        ""
      pending = []
      say(text)
    }
  }
  const say = (text: string) => {
    switch (state.into) {
      case "text":
      case "note":
        if (!state.hidden) {
          ;(state.into === "note" ? note : inline).add(text, {
            ...(state.bold && { bold: true }),
            ...(state.italic && { italic: true }),
            ...(state.strike && { strike: true }),
            ...(state.href !== null && { href: state.href }),
          })
        }
        break
      case "styles":
      case "fonts":
        entry.name += text
        break
      case "title":
        title += text
        break
      case "author":
        author += text
        break
      case "instruction":
        instruction += text
        break
      case "marker":
        marker += text
        break
      case "picture":
        picture.hex += text
        break
      case "skip":
        break
    }
  }
  const endList = () => {
    if (items.length > 0) {
      ;(paragraph.table ? cell : out).push(...nested(items))
      items = []
    }
  }
  const endTable = () => {
    if (row.length > 0 || cell.length > 0) {
      endRow()
    }
    if (rows.length > 0) {
      out.push(...tabled(rows), ...waiting.splice(0))
      rows = []
    }
  }
  const endCell = () => {
    endParagraph()
    endList()
    row.push(cell)
    cell = []
  }
  const endRow = () => {
    if (cell.length > 0) {
      endCell()
    }
    rows.push(row)
    row = []
  }
  const endParagraph = () => {
    settle()
    const words = inline
    inline = new Inline()
    const { listed, level, table } = paragraph
    const said = paragraph.marker
    paragraph.marker = null
    if (words.empty) {
      return
    }
    if (!table) {
      endTable()
    }
    const into = table ? cell : out
    const name = styles.get(paragraph.style ?? -1) ?? ""
    const heading = /^heading (\d)/.exec(name)?.[1]
    const depth =
      heading !== undefined
        ? Number(heading)
        : name === "title"
          ? 1
          : paragraph.outline !== null && paragraph.outline < 9
            ? paragraph.outline + 1
            : null
    if (depth !== null) {
      endList()
      into.push({ kind: "heading", depth, text: words.write("plain") })
    } else if (listed || said !== null) {
      items.push({
        level,
        ordered: /[\p{L}\p{N}]/u.test(said ?? ""),
        blocks: [
          { kind: "paragraph", text: words.write() },
          ...(table ? [] : waiting.splice(0)),
        ],
      })
    } else {
      endList()
      into.push({ kind: "paragraph", text: words.write() })
    }
    if (!table) {
      into.push(...waiting.splice(0))
    }
  }

  for (let at = 0; at < source.length;) {
    const mark = source[at]!
    if (mark === "{") {
      settle()
      stack.push({ ...state })
      at++
    } else if (mark === "}") {
      settle()
      const closed = state.into
      state = stack.pop() ?? state
      if (closed !== state.into) {
        if (closed === "instruction") {
          link = /HYPERLINK\s+"([^"]+)"/.exec(instruction)?.[1] ?? null
          instruction = ""
        } else if (closed === "marker") {
          paragraph.marker = marker
          marker = ""
        } else if (closed === "note") {
          paragraph = around
          const label = String(++noteCount)
          inline.add(markOf(label))
          if (!note.empty) {
            waiting.push(
              noted(label, [{ kind: "paragraph", text: note.write() }])
            )
          }
          note = new Inline()
        } else if (closed === "picture") {
          const { hex, shown } = picture
          picture = { hex: "", shown: false }
          const address = shown
            ? pictures.add(`picture ${++drawn}`, () => fromHex(hex))
            : null
          if (address !== null && state.into === "text") {
            inline.picture(address, "")
          }
        }
      }
      // An entry of the table of styles or fonts ends with its group.
      if (
        (state.into === "styles" || state.into === "fonts") &&
        entry.number !== null
      ) {
        if (state.into === "styles") {
          styles.set(
            entry.number,
            entry.name.replace(/;$/, "").trim().toLowerCase()
          )
        }
        entry = { number: null, name: "" }
      }
      at++
    } else if (mark === "\\") {
      const next = source[at + 1] ?? ""
      if (/[a-zA-Z]/.test(next)) {
        const word = /^([a-zA-Z]+)(-?\d+)? ?/.exec(
          source.slice(at + 1, at + 48)
        )!
        at += 1 + word[0].length
        const name = word[1]!
        const value = word[2] === undefined ? null : Number(word[2])
        if (name === "bin") {
          at += Math.max(0, value ?? 0)
          continue
        }
        if (name === "u") {
          settle()
          if (skip === 0) {
            say(
              String.fromCharCode(
                value !== null && value < 0 ? value + 65536 : (value ?? 0)
              )
            )
          }
          skip = state.stand
          continue
        }
        if (skip > 0) {
          // A control word standing in for a Unicode character.
          skip--
          continue
        }
        settle()
        control(name, value)
      } else if (next === "'") {
        const byte = Number.parseInt(source.slice(at + 2, at + 4), 16)
        at += 4
        if (skip > 0) {
          skip--
        } else if (!Number.isNaN(byte)) {
          const now = fonts.get(state.font ?? -1) ?? page
          if (now !== pendingPage) {
            settle()
            pendingPage = now
          }
          pending.push(byte)
        }
      } else {
        at += 2
        if (skip > 0) {
          skip--
        } else if (next === "*") {
          // Marks a group that may be left out when it is not understood.
          const word = /^\\([a-zA-Z]+)/.exec(source.slice(at, at + 40))?.[1]
          // A field's instructions are read, and so is the picture that
          // newer programs are meant to show.
          if (word !== "fldinst" && word !== "shppict") {
            settle()
            state.into = "skip"
          }
        } else {
          settle()
          if (next === "~") {
            say("\u00A0")
          } else if (next === "_") {
            say("-")
          } else if ("{}\\".includes(next)) {
            say(next)
          } else if (next === "\n" || next === "\r") {
            control("par", null)
          }
        }
      }
    } else if (mark === "\n" || mark === "\r") {
      at++
    } else {
      // Plain characters, up to the next mark.
      let end = at + 1
      while (end < source.length && !"{}\\\n\r".includes(source[end]!)) {
        end++
      }
      let text = source.slice(at, end)
      at = end
      if (skip > 0) {
        const passed = Math.min(skip, text.length)
        skip -= passed
        text = text.slice(passed)
      }
      if (text !== "") {
        settle()
        say(text)
      }
    }
  }

  function control(name: string, value: number | null) {
    const sign = SIGNS[name]
    if (sign !== undefined) {
      say(sign)
      return
    }
    const on = value !== 0
    switch (name) {
      case "par":
      case "sect":
      case "page":
        if (state.into === "text") {
          endParagraph()
        } else if (state.into === "note" && !note.empty) {
          note.break()
        }
        break
      case "line":
        if (state.into === "text") {
          inline.break()
        }
        break
      case "cell":
        endCell()
        break
      case "row":
        endRow()
        break
      case "pard":
        paragraph = {
          style: null,
          outline: null,
          listed: false,
          level: 0,
          marker: paragraph.marker,
          table: false,
        }
        break
      case "intbl":
        paragraph.table = true
        break
      case "s":
        if (state.into === "styles") {
          entry.number = value
        } else {
          paragraph.style = value
        }
        break
      case "outlinelevel":
        paragraph.outline = value
        break
      case "ls":
        paragraph.listed = (value ?? 0) > 0
        break
      case "ilvl":
        paragraph.level = value ?? 0
        break
      case "b":
        state.bold = on
        break
      case "i":
        state.italic = on
        break
      case "strike":
        state.strike = on
        break
      case "v":
        state.hidden = on
        break
      case "plain":
        state.bold = false
        state.italic = false
        state.strike = false
        state.hidden = false
        break
      case "f":
        if (state.into === "fonts") {
          entry.number = value
        } else {
          state.font = value
        }
        break
      case "fcharset":
        if (state.into === "fonts" && entry.number !== null && value !== null) {
          const known = CHARSETS[value]
          if (known !== undefined) {
            fonts.set(entry.number, known)
          }
        }
        break
      case "ansicpg":
        page = value ?? 1252
        pendingPage = page
        break
      case "mac":
        page = 10000
        pendingPage = page
        break
      case "uc":
        state.stand = value ?? 1
        break
      case "fonttbl":
        state.into = "fonts"
        break
      case "stylesheet":
        state.into = "styles"
        break
      case "info":
        state.into = "skip"
        break
      case "title":
        if (stack.at(-1)?.into === "skip") {
          state.into = "title"
        }
        break
      case "author":
        if (stack.at(-1)?.into === "skip") {
          state.into = "author"
        }
        break
      case "footnote":
        if (state.into === "text") {
          state.into = "note"
          // What a note says of its own paragraph is not of the one around.
          around = paragraph
          paragraph = { ...paragraph }
        } else {
          state.into = "skip"
        }
        break
      case "fldinst":
        state.into = "instruction"
        break
      case "fldrslt":
        state.href = link
        link = null
        break
      case "listtext":
      case "pntext":
        state.into = "marker"
        break
      case "pict":
        if (state.into === "text") {
          state.into = "picture"
        }
        break
      case "pngblip":
      case "jpegblip":
        if (state.into === "picture") {
          picture.shown = true
        }
        break
      // What a picture says of itself is not part of it.
      case "picprop":
      case "blipuid":
        state.into = "skip"
        break
      default:
        if (APART.has(name)) {
          state.into = "skip"
        }
    }
  }

  endParagraph()
  endList()
  endTable()
  return {
    title: title.trim() || null,
    author: author.trim() || null,
    language: null,
    units: [{ title: null, depth: 0, blocks: out }],
  }
}
