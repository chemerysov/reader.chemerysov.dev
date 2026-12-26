// PDF.js, which opens a PDF, draws its pages and reads the text written in
// it. Loaded only when a PDF is opened: it is as large as the rest of the
// app. Its build for older browsers, since Reader runs in browsers back to
// 2023 and the other is written for the newest.

// oxlint-disable-next-line import/no-unassigned-import -- Loaded for what it does.
import "./polyfills"

import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist"

import type { Marked, Tag } from "./tags"
import { givenTitle } from "./title"
import { type Measure, type TextRun, wordsOf } from "./words"

// PDF.js's own files, which `tools/pdfjs.ts` puts beside the app: the
// decoders some pictures need, and the fonts and character maps a file may
// leave out.
const FILES = "/pdfjs/"

export type PageSize = { width: number; height: number }

/** An entry of a document's own table of contents. */
export type OutlineEntry = {
  title: string
  /** How deep it is nested, from 0. */
  depth: number
  /** The page it leads to, counted from 0, once that is known. */
  page: () => Promise<number | null>
}

/** A place a document's own link leads to: a page, and how far down it. */
export type Target = { page: number; top: number }

type Box = { x: number; y: number; w: number; h: number }

/** A link of a page: where it lies, and the address or place it leads to. */
export type PageLink = { boxes: Box[] } & (
  { url: string; to?: never } | { to: Target; url?: never }
)

export type Rendering = { done: Promise<void>; cancel: () => void }

export type Written = {
  words: Marked[]
  size: PageSize
  picture: boolean
  /** The page's structure, where the file carries one. */
  tags: Tag | null
}

export type Pdf = {
  /** How many pages it has. */
  pages: number
  /** The title its file gives, if it gives a sensible one. */
  title: string | null
  size: (page: number) => Promise<PageSize>
  /**
   * The words written in a page, the page's size, and whether a picture
   * covers most of it, as the picture of a scanned page does.
   */
  words: (page: number) => Promise<Written>
  /** Draws a page into a canvas, `scale` pixels to each of its units. */
  render: (page: number, canvas: HTMLCanvasElement, scale: number) => Rendering
  /** Lets go of what was kept to draw a page, once it is out of sight. */
  release: (page: number) => void
  /** A picture of a page, its longer side `side` pixels, for the models. */
  picture: (page: number, side: number) => Promise<ImageBitmap>
  outline: () => Promise<OutlineEntry[]>
  links: (page: number) => Promise<PageLink[]>
  close: () => void
}

/** The file could not be opened as a PDF. */
export class PdfError extends Error {}

function canvasMeasure(): Measure {
  const context =
    typeof OffscreenCanvas === "undefined"
      ? document.createElement("canvas").getContext("2d")
      : new OffscreenCanvas(1, 1).getContext("2d")
  let font = ""
  return (text, family) => {
    if (context === null) {
      return text.length
    }
    if (family !== font) {
      font = family
      context.font = `100px ${family}`
    }
    return context.measureText(text).width
  }
}

// PDF.js's own worker, which reads the file off the page's thread. One for
// every PDF opened; built with the app, so that it is served as a script.
let worker: Worker | null = null

// PDF.js opens nothing while its worker is closing a PDF, so the next waits
// for the last to be closed.
let closed: Promise<unknown> = Promise.resolve()

const sizeOf = (proxy: PDFPageProxy): PageSize => {
  const { width, height } = proxy.getViewport({ scale: 1 })
  return { width, height }
}

// A page with fewer letters than this may be a picture with a line of text
// stamped on it.
const SPARSE = 600
// A picture that covers this share of a page is the page.
const MOST = 0.6

/** `second` applied before `first`, as the file's matrices multiply. */
function multiply(first: number[], second: number[]): number[] {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = first
  const [g = 1, h = 0, i = 0, j = 1, k = 0, l = 0] = second
  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ]
}

/** What is used of what PDF.js says of a link. */
type Annotation = {
  subtype?: string
  rect: number[]
  /** The corners of each of its lines, eight numbers to a line. */
  quadPoints?: ArrayLike<number>
  url?: string
  dest?: unknown
  /** One of the named steps, such as to the next page. */
  action?: string
}

/** The boxes a link lies in, a line each, as the file measures them. */
function boxesOf({
  rect,
  quadPoints,
}: Annotation): [number, number, number, number][] {
  const points = Array.from(quadPoints ?? [])
  if (points.length < 8) {
    const [left = 0, bottom = 0, right = 0, top = 0] = rect
    return [[left, bottom, right, top]]
  }
  return Array.from({ length: Math.floor(points.length / 8) }, (_, line) => {
    const corners = points.slice(line * 8, line * 8 + 8)
    const across = corners.filter((_each, i) => i % 2 === 0)
    const up = corners.filter((_each, i) => i % 2 === 1)
    return [
      Math.min(...across),
      Math.min(...up),
      Math.max(...across),
      Math.max(...up),
    ]
  })
}

const numbersOf = (values: unknown[]): number[] =>
  values.filter((value) => typeof value === "number")

const isMatrix = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length === 6

/**
 * Whether one picture covers most of a page: followed through the page's
 * drawing commands, each picture a unit square under the matrix then in
 * force.
 */
async function isPicture(proxy: PDFPageProxy): Promise<boolean> {
  const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const [left = 0, bottom = 0, right = 0, top = 0] = proxy.view
  const whole = Math.abs((right - left) * (top - bottom))
  try {
    const { fnArray, argsArray } = await proxy.getOperatorList()
    let matrix = [1, 0, 0, 1, 0, 0]
    const saved: number[][] = []
    for (let index = 0; index < fnArray.length; index++) {
      const args: unknown = argsArray[index]
      const first: unknown = Array.isArray(args) ? args[0] : undefined
      switch (fnArray[index]) {
        case OPS.save:
          saved.push(matrix)
          break
        case OPS.restore:
          matrix = saved.pop() ?? matrix
          break
        case OPS.transform:
          if (isMatrix(args)) {
            matrix = multiply(matrix, args)
          }
          break
        case OPS.paintFormXObjectBegin:
          saved.push(matrix)
          if (isMatrix(first)) {
            matrix = multiply(matrix, first)
          }
          break
        case OPS.paintFormXObjectEnd:
          matrix = saved.pop() ?? matrix
          break
        case OPS.paintImageXObject:
        case OPS.paintInlineImageXObject:
        case OPS.paintImageMaskXObject: {
          const [a = 0, b = 0, c = 0, d = 0] = matrix
          if (Math.abs(a * d - b * c) >= whole * MOST) {
            return true
          }
          break
        }
      }
    }
  } catch {
    // A page whose drawing cannot be read is taken at its text.
  }
  return false
}

type StructTree = Awaited<ReturnType<PDFPageProxy["getStructTree"]>>

/** A page's structure, its marks numbered by `numberOf`. */
function tagOf(node: StructTree, numberOf: (id: string) => number): Tag {
  return {
    role: node.role,
    ...("alt" in node && typeof node.alt === "string" && { alt: node.alt }),
    ...(node.colSpan !== undefined && { span: node.colSpan }),
    children: node.children.flatMap((child): (Tag | number)[] =>
      "children" in child
        ? [tagOf(child, numberOf)]
        : child.type === "content" && child.id !== undefined
          ? [numberOf(child.id)]
          : []
    ),
  }
}

/** What PDF.js names a page of the file by. */
const isReference = (value: unknown): value is { num: number; gen: number } =>
  typeof value === "object" &&
  value !== null &&
  "num" in value &&
  "gen" in value

export async function openPdf(file: Blob): Promise<Pdf> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs")
  worker ??= new Worker(new URL("./pdf-worker.ts", import.meta.url), {
    type: "module",
  })
  pdfjs.GlobalWorkerOptions.workerPort = worker
  await closed

  // The file is read from where the browser keeps it, piece by piece as
  // PDF.js asks, so that a long book is never in memory whole.
  class FromBlob extends pdfjs.PDFDataRangeTransport {
    override requestDataRange(begin: number, end: number) {
      void file
        .slice(begin, end)
        .arrayBuffer()
        .then((piece) => this.onDataRange(begin, new Uint8Array(piece)))
    }
  }

  let doc: PDFDocumentProxy
  try {
    doc = await pdfjs.getDocument({
      range: new FromBlob(file.size, null),
      disableStream: true,
      disableAutoFetch: true,
      cMapUrl: `${FILES}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${FILES}standard_fonts/`,
      wasmUrl: `${FILES}wasm/`,
      iccUrl: `${FILES}iccs/`,
      // Forms that are programs of their own are not run.
      enableXfa: false,
    }).promise
  } catch (error) {
    // What PDF.js made of it, for whoever looks into why.
    console.warn(error)
    const name = error instanceof Error ? error.name : ""
    throw new PdfError(
      name === "PasswordException"
        ? "This PDF is locked with a password."
        : // Not the file's fault: PDF.js asked for what the browser lacks.
          name === "TypeError" || name === "ReferenceError"
          ? "This browser is too old to open PDFs."
          : "This file could not be opened as a PDF.",
      { cause: error }
    )
  }

  const measure = canvasMeasure()
  const page = (index: number): Promise<PDFPageProxy> => doc.getPage(index + 1)

  let title: string | null = null
  try {
    const { info } = await doc.getMetadata()
    title = givenTitle(
      typeof info === "object" && "Title" in info ? info.Title : null
    )
  } catch {
    // A file without a title is named after itself.
  }

  // The place a destination names, by itself or by its name in the file.
  async function targetOf(dest: unknown): Promise<Target | null> {
    try {
      const named: unknown =
        typeof dest === "string" ? await doc.getDestination(dest) : dest
      if (!Array.isArray(named)) {
        return null
      }
      const [first, kind, ...rest] = named as unknown[]
      const index =
        typeof first === "number"
          ? first
          : isReference(first)
            ? await doc.getPageIndex(first)
            : -1
      if (index < 0 || index >= doc.numPages) {
        return null
      }
      const name =
        typeof kind === "object" && kind !== null && "name" in kind
          ? kind.name
          : null
      // How far down, where the kind of destination says.
      const height =
        name === "XYZ"
          ? rest[1]
          : name === "FitH" || name === "FitBH"
            ? rest[0]
            : name === "FitR"
              ? rest[3]
              : null
      if (typeof height !== "number") {
        return { page: index, top: 0 }
      }
      const viewport = (await page(index)).getViewport({ scale: 1 })
      const [, y = 0] = numbersOf(viewport.convertToViewportPoint(0, height))
      return { page: index, top: Math.min(Math.max(y, 0), viewport.height) }
    } catch {
      // A link to nowhere.
      return null
    }
  }

  async function linksOf(index: number): Promise<PageLink[]> {
    const proxy = await page(index)
    const viewport = proxy.getViewport({ scale: 1 })
    const around: Record<string, number> = {
      FirstPage: 0,
      PrevPage: index - 1,
      NextPage: index + 1,
      LastPage: doc.numPages - 1,
    }
    const links: PageLink[] = []
    const annotations: Annotation[] = await proxy.getAnnotations()
    for (const link of annotations) {
      if (link.subtype !== "Link") {
        continue
      }
      const boxes = boxesOf(link).map(([left, bottom, right, top]) => {
        const [x1 = 0, y1 = 0] = numbersOf(
          viewport.convertToViewportPoint(left, bottom)
        )
        const [x2 = 0, y2 = 0] = numbersOf(
          viewport.convertToViewportPoint(right, top)
        )
        return {
          x: Math.min(x1, x2),
          y: Math.min(y1, y2),
          w: Math.abs(x2 - x1),
          h: Math.abs(y2 - y1),
        }
      })
      // PDF.js gives an address only where it is one that is safe to open.
      if (typeof link.url === "string") {
        links.push({ boxes, url: link.url })
        continue
      }
      const to = await targetOf(
        link.dest ?? [around[link.action ?? ""] ?? null]
      )
      if (to !== null) {
        links.push({ boxes, to })
      }
    }
    return links
  }
  const links = new Map<number, Promise<PageLink[]>>()

  function render(
    index: number,
    canvas: HTMLCanvasElement,
    scale: number
  ): Rendering {
    let task: { cancel: () => void } | null = null
    let cancelled = false
    const done = page(index).then(async (proxy) => {
      if (cancelled) {
        return
      }
      const viewport = proxy.getViewport({ scale })
      canvas.width = Math.max(1, Math.round(viewport.width))
      canvas.height = Math.max(1, Math.round(viewport.height))
      const rendering = proxy.render({ canvas, viewport })
      task = rendering
      try {
        await rendering.promise
      } catch (error) {
        // One that was cancelled ends this way.
        if (!cancelled) {
          throw error
        }
      }
    })
    return {
      done,
      cancel() {
        cancelled = true
        task?.cancel()
      },
    }
  }

  return {
    pages: doc.numPages,
    title,
    size: async (index) => sizeOf(await page(index)),
    async words(index) {
      const proxy = await page(index)
      const viewport = proxy.getViewport({ scale: 1 })
      const [content, structure] = await Promise.all([
        proxy.getTextContent({ includeMarkedContent: true }),
        // A file whose structure is broken is read without it.
        proxy.getStructTree().catch(() => null),
      ])
      const marks = new Map<string, number>()
      const numberOf = (id: string) => {
        const known = marks.get(id) ?? marks.size
        marks.set(id, known)
        return known
      }
      const runs: TextRun[] = []
      // The marks a run is under, the innermost last; one may have no name.
      const under: (string | undefined)[] = []
      for (const item of content.items) {
        if ("str" in item) {
          const mark = under.findLast((id) => id !== undefined)
          runs.push({
            ...item,
            ...(mark !== undefined && { mark: numberOf(mark) }),
          })
        } else if (item.type === "endMarkedContent") {
          under.pop()
        } else {
          under.push(item.id)
        }
      }
      const words = wordsOf(runs, content.styles, viewport.transform, measure)
      const letters = words.reduce((sum, word) => sum + word.text.length, 0)
      return {
        words,
        size: { width: viewport.width, height: viewport.height },
        // PDF.js gives an empty one for a file that has none.
        tags: structure == null ? null : tagOf(structure, numberOf),
        // Looked for only where the page has little text of its own.
        picture: letters < SPARSE && (await isPicture(proxy)),
      }
    },
    render,
    release(index) {
      void page(index)
        .then((proxy) => proxy.cleanup())
        // One that is being drawn again keeps what it has.
        .catch(() => undefined)
    },
    async picture(index, side) {
      const { width, height } = sizeOf(await page(index))
      const canvas = document.createElement("canvas")
      await render(index, canvas, side / Math.max(width, height)).done
      const picture = await createImageBitmap(canvas)
      // Lets go of its pixels at once.
      canvas.width = 0
      canvas.height = 0
      return picture
    },
    async outline() {
      type Node = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>[number]
      const entries: OutlineEntry[] = []
      const walk = (nodes: Node[], depth: number) => {
        for (const node of nodes) {
          const { dest } = node
          entries.push({
            title: node.title.trim(),
            depth,
            page: async () => (await targetOf(dest))?.page ?? null,
          })
          walk(node.items, depth + 1)
        }
      }
      try {
        walk((await doc.getOutline()) ?? [], 0)
      } catch {
        // A broken table of contents is no table of contents.
      }
      return entries.filter((entry) => entry.title !== "")
    },
    links(index) {
      const found =
        links.get(index) ??
        // A page whose links are broken has none.
        linksOf(index).catch(() => [])
      links.set(index, found)
      return found
    },
    close() {
      closed = Promise.allSettled([closed, doc.loadingTask.destroy()])
    },
  }
}
