// What a file is opened as: a text, or, when it is long, a book of sections
// that are shown and read one at a time.

import { type Item, nested } from "./lists"
import { type Block, toMarkdown, unmarked, wordsOf } from "./markdown"
import type { Picture, Pictures } from "./pictures"

/** A part of a document as it was read from its file. */
export type Unit = {
  /** As the document's table of contents names it. */
  title: string | null
  /** How deep in the table of contents it is, from 0. */
  depth: number
  blocks: Block[]
}

/** What was read from a file, before it is cut into sections. */
export type Read = {
  title: string | null
  author: string | null
  language: string | null
  units: Unit[]
}

export type Section = {
  title: string
  depth: number
  /** Markdown. */
  text: string
  /** It goes on from the section before, under the same title. */
  continued: boolean
}

/** The pictures a text or a book shows, by the names its Markdown gives. */
export type Shown = Record<string, Picture>

export type Imported =
  | { kind: "text"; text: string; pictures: Shown }
  | {
      kind: "book"
      title: string
      author: string | null
      language: string | null
      sections: Section[]
      pictures: Shown
    }

// Only the pictures that what was made of the document still names.
function shown(texts: string[], pictures: Pictures | null): Shown {
  const kept: Shown = {}
  if (pictures !== null) {
    for (const text of texts) {
      for (const [, name] of text.matchAll(/\]\(picture:([\w.]+)#/g)) {
        const picture = pictures.kept[name ?? ""]
        if (name !== undefined && picture !== undefined) {
          kept[name] = picture
        }
      }
    }
  }
  return kept
}

/** A document longer than this, in characters, is kept as a book. */
export const LONGEST_TEXT = 100_000
// A section longer than this is cut where a block ends.
const LONGEST_SECTION = 60_000
const TITLE_LENGTH = 80

const short = (text: string) =>
  text.length > TITLE_LENGTH
    ? `${text.slice(0, TITLE_LENGTH).trimEnd()}…`
    : text

/** A file's name without its extension, as a title of last resort. */
export function nameOf(file: string): string {
  return (
    file
      .replace(/^.*[/\\]/, "")
      .replace(/\.(?:fb2\.zip|[a-z0-9]{1,8})$/i, "")
      .trim() || "Untitled"
  )
}

// Units from one run of blocks: cut at the headings of the highest level
// that the document has more than one of.
function atHeadings(blocks: Block[]): Unit[] {
  const counts = new Map<number, number>()
  for (const block of blocks) {
    if (block.kind === "heading") {
      counts.set(block.depth, (counts.get(block.depth) ?? 0) + 1)
    }
  }
  const level = Math.min(
    ...[...counts].filter(([, count]) => count > 1).map(([depth]) => depth)
  )
  if (level === Infinity) {
    return [{ title: null, depth: 0, blocks }]
  }
  const units: Unit[] = []
  for (const block of blocks) {
    if (
      units.length === 0 ||
      (block.kind === "heading" && block.depth <= level)
    ) {
      units.push({ title: null, depth: 0, blocks: [] })
    }
    units.at(-1)!.blocks.push(block)
  }
  return units
}

const CONTENTS =
  /^(?:table of contents|contents|зміст|содержание|оглавление|inhalt|inhaltsverzeichnis|table des matières|sommaire|índice|indice|contenido|sommario|spis treści)$/i

// A page that only lists the parts of the book, which its contents already
// do, and which nobody wants read aloud.
function isContents(unit: Unit): boolean {
  const [first, ...rest] = unit.blocks
  const name =
    unit.title ?? (first === undefined ? "" : unmarked(wordsOf(first)))
  return (
    CONTENTS.test(name.trim()) &&
    rest.every(
      (block) =>
        block.kind === "list" ||
        block.kind === "table" ||
        block.kind === "rule" ||
        (block.kind === "paragraph" &&
          block.text.split("\n").every((line) => line.length <= 120))
    )
  )
}

// The words a block opens with, without a picture's address.
const opening = (block: Block) =>
  unmarked(wordsOf(block).split("\n", 1)[0] ?? "")

function titleOf(unit: Unit, named: string): string {
  if (unit.title !== null && unit.title.trim() !== "") {
    return short(unit.title.replace(/\s+/g, " ").trim())
  }
  const heading = unit.blocks.find((block) => block.kind === "heading")
  const first = heading ?? unit.blocks.find((block) => opening(block) !== "")
  // A part that is only pictures, as a cover is, has no words to be named by.
  return short(first === undefined ? "" : opening(first)) || named
}

// A unit as sections: one, or several where it is long.
function cut(unit: Unit, named: string): Section[] {
  const title = titleOf(unit, named)
  const sections: Section[] = []
  let held: Block[] = []
  let size = 0
  const end = () => {
    const text = toMarkdown(held)
    if (text.trim() !== "") {
      sections.push({
        title,
        depth: unit.depth,
        text,
        continued: sections.length > 0,
      })
    }
    held = []
    size = 0
  }
  // Into as few pieces as keep each under the longest, all of about one
  // size, and each cut before a heading where one is near.
  const lengths = unit.blocks.map((block) => wordsOf(block).length)
  const whole = lengths.reduce((sum, length) => sum + length, 0)
  const piece = whole / Math.ceil(whole / LONGEST_SECTION)
  unit.blocks.forEach((block, index) => {
    const length = lengths[index]!
    if (
      size > 0 &&
      (size + length / 2 > piece ||
        (block.kind === "heading" && size > piece * 0.8))
    ) {
      end()
    }
    held.push(block)
    size += length
  })
  end()
  return sections
}

// Paragraphs that begin with a bullet are a list written out by hand, as
// some programs save one.
const BULLETS = "•◦▪"

function listed(blocks: Block[]): Block[] {
  const out: Block[] = []
  let items: Item[] = []
  for (const block of blocks) {
    const level =
      block.kind === "paragraph" && /^.\s/u.test(block.text)
        ? BULLETS.indexOf(block.text[0]!)
        : -1
    if (block.kind === "paragraph" && level !== -1) {
      items.push({
        level,
        ordered: false,
        blocks: [{ kind: "paragraph", text: block.text.slice(1).trim() }],
      })
      continue
    }
    if (items.length > 0) {
      out.push(...nested(items))
      items = []
    }
    out.push(block)
  }
  return items.length > 0 ? [...out, ...nested(items)] : out
}

// A short paragraph all in bold, with no full stop, is a heading in a
// document that marks none: the first is the document's title.
function promoted(units: Unit[]): Unit[] {
  if (
    units.some((unit) => unit.blocks.some((block) => block.kind === "heading"))
  ) {
    return units
  }
  let first = true
  return units.map((unit) => ({
    ...unit,
    blocks: unit.blocks.map((block, index): Block => {
      const words =
        block.kind === "paragraph"
          ? /^\*\*([^*\n]{1,120})\*\*$/.exec(block.text)?.[1]
          : undefined
      if (words === undefined || /[.,;:]$/.test(words)) {
        first = false
        return block
      }
      const depth = first && index === 0 ? 1 : 2
      first = false
      return { kind: "heading", depth, text: words }
    }),
  }))
}

/** What was read from a file, as the text or the book it is opened as. */
export function assemble(
  read: Read,
  file: string,
  longest = LONGEST_TEXT,
  pictures: Pictures | null = null
): Imported {
  const given = promoted(
    read.units.map((unit) => ({ ...unit, blocks: listed(unit.blocks) }))
  )
  const units = (
    given.length === 1 ? atHeadings(given[0]!.blocks) : given
  ).filter((unit) => unit.blocks.some((block) => wordsOf(block).trim() !== ""))
  const title = short(read.title?.replace(/\s+/g, " ").trim() || nameOf(file))
  const sections = units
    .filter((unit) => units.length === 1 || !isContents(unit))
    .flatMap((unit, index) => cut(unit, index === 0 ? title : "Pictures"))
  const length = sections.reduce((sum, section) => sum + section.text.length, 0)
  if (length > longest) {
    return {
      kind: "book",
      title,
      author: read.author?.replace(/\s+/g, " ").trim() || null,
      language: read.language,
      sections,
      pictures: shown(
        sections.map((section) => section.text),
        pictures
      ),
    }
  }
  const text = sections.map((section) => section.text).join("\n\n")
  // A text is named by its first line: its own heading, or else its title.
  // Past the pictures it may open with, as a book opens with its cover.
  const heading = /^(?:!\[[^\]]*\]\([^)]*\)\s*)*(#+) (.*)/.exec(text)
  const named =
    heading !== null && (heading[1] === "#" || unmarked(heading[2]!) === title)
  return {
    kind: "text",
    text:
      text === "" || named
        ? text
        : `# ${title.replace(/([\\*_`[\]<#])/g, "\\$1")}\n\n${text}`,
    pictures: shown([text], pictures),
  }
}

// A line that opens a chapter in a book kept as plain text.
const CHAPTER =
  /^(?:chapter|part|book|section|глава|часть|розділ|частина|kapitel|chapitre|capítulo|capitolo)\s+(?:\d+|[ivxlcdm]+)\b.{0,80}$/i

/**
 * Text that is already Reader's own, plain or Markdown: opened as it is, or
 * as a book when it is long, cut at its headings and never inside a line.
 */
export function assembleText(
  text: string,
  file: string,
  longest = LONGEST_TEXT
): Imported {
  if (text.length <= longest) {
    return { kind: "text", text, pictures: {} }
  }
  const lines = text.split("\n")
  const marked = lines.some((line) => /^#{1,2} \S/.test(line))
  const sections: Section[] = []
  let held: string[] = []
  let size = 0
  let title: string | null = null
  let fenced = false
  const end = (next: string | null) => {
    const body = held.join("\n").trim()
    if (body !== "") {
      const first =
        title ?? unmarked((body.split("\n", 1)[0] ?? "").replace(/^#+\s*/, ""))
      sections.push({
        title: short(first) || "Untitled",
        depth: 0,
        text: body,
        continued: next === null && sections.length > 0 && title === null,
      })
    }
    held = []
    size = 0
    title = next
  }
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!
    if (/^(?:```|~~~)/.test(line)) {
      fenced = !fenced
    }
    const opens =
      !fenced &&
      (marked
        ? /^#{1,2} \S/.test(line)
        : CHAPTER.test(line.trim()) &&
          (lines[at - 1] ?? "").trim() === "" &&
          (lines[at + 1] ?? "").trim() === "")
    if (opens && size > 0) {
      end(unmarked(line.replace(/^#+\s*/, "")))
    } else if (!fenced && size > LONGEST_SECTION && line.trim() === "") {
      // Where a paragraph ends.
      end(null)
    } else if (opens) {
      title = unmarked(line.replace(/^#+\s*/, ""))
    }
    held.push(line)
    size += line.length + 1
  }
  end(null)
  // The pieces a long section was cut into carry its title.
  for (let at = 1; at < sections.length; at++) {
    if (sections[at]!.continued) {
      sections[at]!.title = sections[at - 1]!.title
    }
  }
  const first = unmarked(
    (text.trim().split("\n", 1)[0] ?? "").replace(/^#+\s*/, "")
  )
  // Named by its first line, as a text is, when that is short enough to be
  // a title.
  return {
    kind: "book",
    title: first !== "" && first.length <= TITLE_LENGTH ? first : nameOf(file),
    author: null,
    language: null,
    sections,
    pictures: {},
  }
}
