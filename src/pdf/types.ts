// What Reader makes of a page of a PDF: its words with where they are, in
// blocks in the order they are read. Places are in the page's own units, a
// seventy-second of an inch, from its top left corner.

export type Box = { x: number; y: number; w: number; h: number }

export type Word = Box & {
  text: string
  /** The height of its letters. */
  size: number
  /** What its font is named, while the page is laid out. */
  font?: string
  /** Raised above its line and small, as the mark of a footnote is. */
  raised?: boolean
}

export type Line = Box & { words: Word[] }

/**
 * What a block of a page is. The names are those of PP-DocLayout, the model
 * that tells them; the geometry that stands in for it uses a few of them.
 */
export const KINDS = [
  "abstract",
  "algorithm",
  "aside_text",
  "chart",
  "content",
  "display_formula",
  "doc_title",
  "figure_title",
  "footer",
  "footer_image",
  "footnote",
  "formula_number",
  "header",
  "header_image",
  "image",
  "inline_formula",
  "number",
  "paragraph_title",
  "reference",
  "reference_content",
  "seal",
  "table",
  "text",
  "vertical_text",
  "vision_footnote",
] as const

export type Kind = (typeof KINDS)[number]

/** A part of a page the layout model found, in the order it is read. */
export type Region = Box & { kind: Kind }

/**
 * A table: its rows from the top, each row's cells from the left, each
 * cell's lines. A cell with nothing in it has no lines.
 */
export type Table = {
  rows: Line[][][]
  /** Whether its first row names the columns. */
  header: boolean
}

export type Block = Box & {
  kind: Kind
  lines: Line[]
  /**
   * The rows and columns of a table, where they could be told. Of a chart,
   * each label with its figures.
   */
  table?: Table
  /** The words that describe a picture, as its file gives them. */
  alt?: string
}

export type PageAnalysis = {
  /** The version of the analysis, so that a kept one can be told as old. */
  version: number
  /** The page's size. */
  width: number
  height: number
  /** In the order they are read. */
  blocks: Block[]
  /** Where the words came from: the file's own text, or recognition. */
  source: "text" | "recognition"
  /** What told the blocks apart: the file's own structure, the layout model,
   * or geometry alone. */
  by: "tags" | "model" | "geometry"
}

/** Which of the blocks that are not running text are read aloud. */
export type Reads = {
  captions: boolean
  footnotes: boolean
  tables: boolean
  references: boolean
  /** Formulas on lines of their own. */
  formulas: boolean
  /** Charts, by their labels and figures, and the words in pictures. */
  charts: boolean
  /** The words a file describes its pictures with. */
  pictures: boolean
  /** The running heads and feet of pages, and their numbers. */
  running: boolean
  /** The raised numbers that point to a note or a source. */
  marks: boolean
}

/** Each page's places in the whole document start this far apart. */
export const PAGE_SPAN = 1_000_000

/** Where a page's text starts in the whole document; pages count from 0. */
export const baseOf = (page: number) => page * PAGE_SPAN
export const pageOf = (place: number) => Math.floor(place / PAGE_SPAN)
