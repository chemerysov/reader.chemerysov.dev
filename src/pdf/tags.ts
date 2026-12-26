// The blocks of a page by the structure its file carries: which words are a
// heading, a paragraph or a cell of a table, and in which order they are
// read, as whatever made the file wrote it down. Browsers, Word and many
// others do. It is taken over what a page looks like, where it covers the
// page and makes sense.

import { isHeaded } from "@/lib/tables"

import { chartOf, labelledFrom } from "./charts"
import { bodySize, byGeometry, kindOf, type Page, placed } from "./layout"
import { boxOf, linesOf } from "./lines"
import type { Block, Kind, Line, Word } from "./types"

/** A part of a page's structure, and the numbers of the marks of its words. */
export type Tag = {
  /** Its role, as the PDF format names them: P, H1, Table, LI. */
  role: string
  /** The words that describe a picture. */
  alt?: string
  span?: number
  children: (Tag | number)[]
}

/** A word of the page, with the mark the file puts it under. */
export type Marked = Word & { mark?: number }

// Roles of the parts a page is made of.
const TITLE = /^(?:H\d?|Title)$/
const WHOLE = new Set([
  "BibEntry",
  "Caption",
  "Code",
  "FENote",
  "Figure",
  "Formula",
  "L",
  "LI",
  "Note",
  "P",
  "TOCI",
  "Table",
])
const isWhole = (role: string) => WHOLE.has(role) || TITLE.test(role)

// Of the page's words this share must be in its structure.
const COVERED = 0.8
// A page of more words than this in one part has no structure to go by.
const LUMP = 150

const isTag = (child: Tag | number): child is Tag => typeof child !== "number"

/** Whether a tag holds parts of the page, and not only words of one. */
const holds = (tag: Tag): boolean =>
  tag.children.some(
    (child) => isTag(child) && (isWhole(child.role) || holds(child))
  )

/** The tags of a role under one, not looking inside those `within` names. */
function under(tag: Tag, role: RegExp, within: RegExp): Tag[] {
  return tag.children.flatMap((child) =>
    !isTag(child)
      ? []
      : role.test(child.role)
        ? [child]
        : within.test(child.role)
          ? []
          : under(child, role, within)
  )
}

class Walk {
  blocks: Block[] = []
  #words = new Map<number, Word[]>()
  #page: Page
  #body: number
  /** Words that are in no part of their own, such as the text of a box. */
  #loose: Word[] = []
  /** What the next part opens with: the number or the dot of an item. */
  #lead: Word[] = []

  constructor(words: readonly Marked[], page: Page) {
    this.#page = page
    this.#body = bodySize(words)
    for (const word of words) {
      if (word.mark !== undefined) {
        const marked = this.#words.get(word.mark)
        if (marked === undefined) {
          this.#words.set(word.mark, [word])
        } else {
          marked.push(word)
        }
      }
    }
  }

  /** The words of a tag, without those of the notes and lists in it. */
  words(tag: Tag, without = /^$/): Word[] {
    return tag.children.flatMap((child) =>
      !isTag(child)
        ? (this.#words.get(child) ?? [])
        : without.test(child.role)
          ? []
          : this.words(child, without)
    )
  }

  flush() {
    if (this.#loose.length === 0) {
      return
    }
    const loose = [...this.#lead, ...this.#loose]
    this.#lead = []
    this.#loose = []
    this.blocks.push(...byGeometry(loose, this.#page))
  }

  add(words: Word[], kind: Kind | null, alt?: string) {
    const all = [...this.#lead, ...words]
    this.#lead = []
    if (all.length === 0 && alt === undefined) {
      return
    }
    const lines = linesOf(all)
    let told = kind
    if (told === null) {
      // What the structure calls a paragraph may be a note or a running
      // head, which is told by where it stands. Its size makes it no title.
      const looks = kindOf(lines, this.#page, this.#body)
      told =
        looks === "doc_title" || looks === "paragraph_title" ? "text" : looks
    }
    this.blocks.push({
      ...boxOf(lines),
      kind: told,
      lines,
      ...(alt !== undefined && { alt }),
    })
  }

  all(tag: Tag) {
    for (const child of tag.children) {
      if (!isTag(child)) {
        this.#loose.push(...(this.#words.get(child) ?? []))
      } else if (isWhole(child.role) || holds(child)) {
        this.flush()
        this.part(child)
        this.flush()
      } else {
        this.#loose.push(...this.words(child))
      }
    }
  }

  part(tag: Tag) {
    const { role } = tag
    if (TITLE.test(role)) {
      this.add(
        this.words(tag),
        this.#page.first === true && this.blocks.length === 0
          ? "doc_title"
          : "paragraph_title"
      )
      return
    }
    switch (role) {
      case "Table":
        this.table(tag)
        return
      case "Figure": {
        const words = this.words(tag)
        const alt = tag.alt?.replace(/\s+/g, " ").trim() ?? ""
        const lines = linesOf(words)
        this.add(
          words,
          words.length > 0 ? "chart" : "image",
          alt === "" ? undefined : alt
        )
        const block = this.blocks.at(-1)
        if (words.length > 0 && block !== undefined) {
          const table = chartOf(lines)
          if (table !== null) {
            block.table = table
          }
        }
        return
      }
      case "Caption":
        this.add(this.words(tag), "figure_title")
        return
      case "Formula":
        this.add(this.words(tag), "display_formula")
        return
      case "BibEntry":
        this.add(this.words(tag), "reference_content")
        return
      case "TOCI":
        this.add(this.words(tag), "content")
        return
      case "Code":
        this.add(this.words(tag), "algorithm")
        return
      case "Note":
      case "FENote":
        this.add(this.words(tag), "footnote")
        return
      case "LI": {
        // Its number or dot goes with the first thing it says.
        for (const label of under(tag, /^Lbl$/, /^L$/)) {
          this.#lead.push(...this.words(label))
        }
        const rest = tag.children.filter(
          (child) => !isTag(child) || child.role !== "Lbl"
        )
        this.all({ role: "LBody", children: rest })
        this.flush()
        if (this.#lead.length > 0) {
          this.add([], null)
        }
        return
      }
      case "P": {
        if (tag.children.some((child) => isTag(child) && holds(child))) {
          this.all(tag)
          return
        }
        this.add(this.words(tag, /^(?:FE)?Note$/), null)
        for (const note of under(tag, /^(?:FE)?Note$/, /^$/)) {
          this.add(this.words(note), "footnote")
        }
        return
      }
      default:
        this.all(tag)
    }
  }

  table(tag: Tag) {
    for (const caption of under(tag, /^Caption$/, /^T[RHD]$/)) {
      this.add(this.words(caption), "figure_title")
    }
    const rows = under(tag, /^TR$/, /^Table$/).map((row) =>
      under(row, /^T[HD]$/, /^$/)
    )
    const cells = rows.flat()
    const wide = Math.max(
      0,
      ...rows.map((row) => row.reduce((sum, cell) => sum + (cell.span ?? 1), 0))
    )
    // One that lays the page out holds parts, not cells.
    const lays = cells.some(
      (cell) =>
        under(cell, /^(?:Table|H\d?)$/, /^$/).length > 0 ||
        under(cell, /^P$/, /^$/).length > 3
    )
    if (wide < 2 || rows.length < 2 || lays) {
      for (const cell of cells) {
        this.all(cell)
        this.flush()
      }
      return
    }
    const lines = rows.map((row) =>
      row.flatMap((cell): Line[][] => [
        linesOf(this.words(cell)),
        // A cell over several columns is in the first of them.
        ...Array.from({ length: (cell.span ?? 1) - 1 }, () => []),
      ])
    )
    for (const row of lines) {
      while (row.length < wide) {
        row.push([])
      }
    }
    const filled = lines.filter((row) => row.some((cell) => cell.length > 0))
    if (filled.length === 0) {
      return
    }
    const texts = filled.map((row) => row.map(textOf))
    const [first = []] = rows
    const named =
      wide > 2 &&
      filled.length > 1 &&
      (first.every((cell) => cell.role === "TH") || isHeaded(texts))
    this.blocks.push({
      ...boxOf(filled.flat(2)),
      kind: "table",
      lines: linesOf(filled.flat(2).flatMap((line) => line.words)),
      table: { rows: filled, header: named },
    })
  }
}

const textOf = (lines: readonly Line[]) =>
  lines.map((line) => line.words.map((word) => word.text).join(" ")).join(" ")

const countOf = (block: Block) =>
  block.lines.reduce((sum, line) => sum + line.words.length, 0)

/** Whether the parts lie over one another, as a structure gone wrong has it. */
function tangled(blocks: readonly Block[]): boolean {
  const parts = blocks.filter((block) => block.lines.length > 1)
  const over = parts.filter((block) =>
    blocks.some(
      (other) =>
        other !== block &&
        other.lines.some((line) => {
          const x = line.x + line.w / 2
          const y = line.y + line.h / 2
          return (
            x > block.x &&
            x < block.x + block.w &&
            y > block.y &&
            y < block.y + block.h
          )
        })
    )
  )
  return over.length > 2 && over.length > parts.length * 0.2
}

/**
 * Parts one after another that are the labels and the figures of a chart,
 * each figure beside its label, as one chart.
 */
function withCharts(blocks: readonly Block[]): Block[] {
  const out: Block[] = []
  let index = 0
  while (index < blocks.length) {
    const chart = labelledFrom(blocks, index)
    if (chart === null) {
      out.push(blocks[index]!)
      index++
      continue
    }
    const lines = chart.table.rows.flat(2)
    out.push({ ...boxOf(lines), kind: "chart", lines, table: chart.table })
    index = chart.end
  }
  return out
}

/**
 * The blocks of a page in the order its structure gives them, or null where
 * the file has none that can be gone by.
 */
export function byTags(
  words: readonly Marked[],
  root: Tag | null,
  page: Page
): Block[] | null {
  if (root === null || words.length === 0) {
    return null
  }
  const walk = new Walk(words, page)
  walk.all(root)
  walk.flush()
  const { blocks } = walk
  const taken = new Set(
    blocks.flatMap((block) => block.lines.flatMap((line) => line.words))
  )
  if (
    taken.size < words.length * COVERED ||
    blocks.some(
      (block) =>
        countOf(block) > LUMP &&
        block.kind !== "table" &&
        countOf(block) > words.length * 0.8
    ) ||
    tangled(blocks)
  ) {
    return null
  }
  // What the structure leaves out, as it does the page's number.
  return placed(
    withCharts(blocks),
    byGeometry(
      words.filter((word) => !taken.has(word)),
      page
    ),
    page
  )
}
