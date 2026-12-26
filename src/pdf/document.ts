// A PDF that is open: its pages made into text as they are needed, the pages
// in sight and the pages about to be read first, and the reading of it page
// after page.

import { keepPage, keptPage } from "@/lib/library"
import type { Part, SpeechPlayer } from "@/speech/speech-player"

import type { OutlineEntry, PageLink, PageSize, Pdf, Written } from "./engine"
import { furnitureKey, layOut } from "./layout"
import { byTags, type Marked } from "./tags"
import { linesOf } from "./lines"
import { type PageText, pageText } from "./text"
import {
  baseOf,
  type PageAnalysis,
  pageOf,
  type Reads,
  type Region,
  type Word,
} from "./types"

/** What the models make of the picture of a page, in shares of its size. */
export type Vision = {
  /** The parts of the page, in the order they are read. */
  regions: (picture: ImageBitmap) => Promise<Region[]>
  /** The words printed on it. */
  recognise: (picture: ImageBitmap) => Promise<Word[]>
}

// Raised whenever a page would be made into text differently, so that what
// was kept of it before is made again.
const VERSION = 3
// A page with fewer letters than this written in its file is a picture of a
// page, and is recognised.
const WRITTEN = 12
// The longer side of the picture of a page, for telling its parts and for
// recognising its words.
const LAYOUT_SIDE = 1000
const RECOGNITION_SIDE = 2000
// Pages are made ready this far beyond the one being read.
const AHEAD = 2
// How far around a page lines that repeat are looked for, as the running
// heads of a book repeat.
const AROUND = 2

type Job = {
  promise: Promise<PageAnalysis>
  resolve: (analysis: PageAnalysis) => void
  reject: (error: unknown) => void
  /** Something waits for it, as a reading does. */
  urgent: boolean
}

const round = (value: number) => Math.round(value * 100) / 100

function scaled(word: Word, { width, height }: PageSize): Word {
  return {
    text: word.text,
    x: round(word.x * width),
    y: round(word.y * height),
    w: round(word.w * width),
    h: round(word.h * height),
    size: round(word.size * height),
  }
}

export class PdfDocument {
  readonly pdf: Pdf
  readonly pages: number
  /** The entry of the library it is kept as, if it is kept. */
  readonly id: number | null
  /** The size of each page, the first page's until its own is known. */
  sizes: PageSize[]
  #vision: (() => Vision) | null
  #layout: boolean
  #reads: Reads
  #analyses = new Map<number, PageAnalysis>()
  #texts = new Map<number, PageText>()
  #jobs = new Map<number, Job>()
  #inSight: number[] = []
  #running = false
  #closed = false
  #written = new Map<number, Promise<Written>>()
  #listeners = new Set<() => void>()
  #version = 0
  #readingToken = 0

  /**
   * `vision` gives the models when a page needs them; without it, pages that
   * are pictures stay unread. `layout` has the layout model tell the parts
   * of every page, where geometry would otherwise.
   */
  constructor(
    pdf: Pdf,
    first: PageSize,
    options: {
      id: number | null
      reads: Reads
      vision: (() => Vision) | null
      layout: boolean
    }
  ) {
    this.pdf = pdf
    this.pages = pdf.pages
    this.id = options.id
    this.sizes = Array.from({ length: pdf.pages }, () => first)
    this.#reads = options.reads
    this.#vision = options.vision
    this.#layout = options.layout && options.vision !== null
    void this.#measure()
  }

  /** Where the document's text ends. */
  get end(): number {
    return baseOf(this.pages)
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  /** Changes whenever a page is made into text, or the sizes are known. */
  getSnapshot = () => this.#version

  #changed() {
    this.#version++
    for (const listener of this.#listeners) {
      listener()
    }
  }

  // The pages' own sizes, a few at a time so that opening is not held up.
  async #measure() {
    const sizes = [...this.sizes]
    let differs = false
    for (let page = 1; page < this.pages && !this.#closed; page++) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- One after another, lightly.
        const size = await this.pdf.size(page)
        if (
          size.width !== sizes[page]!.width ||
          size.height !== sizes[page]!.height
        ) {
          sizes[page] = size
          differs = true
        }
      } catch {
        // A broken page keeps the first page's size.
      }
    }
    if (differs && !this.#closed) {
      this.sizes = sizes
      this.#changed()
    }
  }

  setReads(reads: Reads) {
    this.#reads = reads
    this.#texts.clear()
    this.#changed()
  }

  /** Has the layout model tell the parts of the pages, or geometry. */
  setLayout(layout: boolean) {
    const wanted = layout && this.#vision !== null
    if (wanted !== this.#layout) {
      this.#layout = wanted
      this.#readingToken++
      this.#analyses.clear()
      this.#texts.clear()
      this.#changed()
      this.wants(this.#inSight)
    }
  }

  /** What was made of a page, if it was made already. */
  analysed(page: number): PageAnalysis | null {
    return this.#analyses.get(page) ?? null
  }

  /** The spoken text of a page, if the page was made into text already. */
  text(page: number): PageText | null {
    const analysis = this.#analyses.get(page)
    if (analysis === undefined) {
      return null
    }
    let text = this.#texts.get(page)
    if (text === undefined) {
      text = pageText(analysis.blocks, this.#reads)
      this.#texts.set(page, text)
    }
    return text
  }

  /** The spoken text of a page, made first if need be. */
  async textOf(page: number): Promise<PageText> {
    await this.analysis(page)
    return this.text(page)!
  }

  /** Makes a page into text, ahead of everything that only may be wanted. */
  analysis(page: number): Promise<PageAnalysis> {
    const done = this.#analyses.get(page)
    if (done !== undefined) {
      return Promise.resolve(done)
    }
    const job = this.#job(page)
    job.urgent = true
    void this.#run()
    return job.promise
  }

  /** The pages in sight, which are made into text when nothing waits. */
  wants(pages: number[]) {
    this.#inSight = pages
    for (const page of pages) {
      if (!this.#analyses.has(page)) {
        this.#job(page)
      }
    }
    void this.#run()
  }

  #job(page: number): Job {
    let job = this.#jobs.get(page)
    if (job === undefined) {
      let resolve!: Job["resolve"]
      let reject!: Job["reject"]
      const promise = new Promise<PageAnalysis>((done, failed) => {
        resolve = done
        reject = failed
      })
      // One that nothing waits for may fail unheard.
      promise.catch(() => undefined)
      job = { promise, resolve, reject, urgent: false }
      this.#jobs.set(page, job)
    }
    return job
  }

  async #run() {
    if (this.#running) {
      return
    }
    this.#running = true
    try {
      for (;;) {
        const urgent = [...this.#jobs].find(([, job]) => job.urgent)?.[0]
        const page =
          urgent ?? this.#inSight.find((wanted) => this.#jobs.has(wanted))
        if (page === undefined || this.#closed) {
          break
        }
        const job = this.#jobs.get(page)!
        try {
          // oxlint-disable-next-line no-await-in-loop -- One page at a time.
          const analysis = await this.#analyse(page)
          this.#analyses.set(page, analysis)
          job.resolve(analysis)
          this.#changed()
        } catch (error) {
          job.reject(error)
        }
        this.#jobs.delete(page)
      }
    } finally {
      this.#running = false
    }
  }

  // What the file has written on a page; the last few are kept, since a page
  // is also looked at for the pages around it.
  #wordsOf(page: number) {
    let written = this.#written.get(page)
    if (written === undefined) {
      written = this.pdf.words(page)
      this.#written.set(page, written)
      if (this.#written.size > 12) {
        this.#written.delete(this.#written.keys().next().value!)
      }
    }
    return written
  }

  // The lines at the top and bottom of the pages around one, which are a
  // book's running heads and feet when the page has them too.
  async #furniture(page: number): Promise<Set<string>> {
    const keys = new Set<string>()
    const around = []
    for (let other = page - AROUND; other <= page + AROUND; other++) {
      if (other !== page && other >= 0 && other < this.pages) {
        around.push(other)
      }
    }
    await Promise.all(
      around.map(async (other) => {
        try {
          const { words, size } = await this.#wordsOf(other)
          for (const line of linesOf(words)) {
            if (
              line.y + line.h < size.height * 0.15 ||
              line.y > size.height * 0.85
            ) {
              keys.add(
                furnitureKey(line.words.map((word) => word.text).join(" "))
              )
            }
          }
        } catch {
          // A page that cannot be read says nothing of its neighbours.
        }
      })
    )
    return keys
  }

  async #analyse(page: number): Promise<PageAnalysis> {
    if (this.id !== null) {
      const kept = await keptPage(this.id, page).catch(() => null)
      if (
        kept?.version === VERSION &&
        (kept.by === "tags" || (kept.by === "model") === this.#layout)
      ) {
        return kept
      }
    }
    const written = await this.#wordsOf(page)
    const { size } = written
    let { words } = written
    let source: PageAnalysis["source"] = "text"
    let regions: Region[] | null = null
    const vision = this.#vision?.() ?? null
    const letters = words.reduce((sum, word) => sum + word.text.length, 0)
    // A picture of a page: with no text in the file, or only a line of it
    // stamped on, as a library stamps the scans it lends.
    if (vision !== null && (letters < WRITTEN || written.picture)) {
      const picture = await this.pdf.picture(page, RECOGNITION_SIDE)
      // The model takes the picture for itself, so each gets one.
      const copy = this.#layout ? await createImageBitmap(picture) : null
      words = (await vision.recognise(picture)).map((word) =>
        scaled(word, size)
      )
      source = "recognition"
      if (copy !== null) {
        // Without the layout model, geometry tells the parts.
        regions = await vision.regions(copy).catch(() => null)
      }
    } else {
      // What the file itself says of the page's parts goes before what they
      // look like.
      const blocks = byTags(words, written.tags, {
        ...size,
        first: page === 0,
        furniture: await this.#furniture(page),
      })
      if (blocks !== null) {
        return this.#keep(page, {
          version: VERSION,
          width: size.width,
          height: size.height,
          blocks,
          source,
          by: "tags",
        })
      }
    }
    if (source === "text" && vision !== null && this.#layout && letters > 0) {
      regions = await vision
        .regions(await this.pdf.picture(page, LAYOUT_SIDE))
        .catch(() => null)
    }
    const furniture =
      regions === null && source === "text"
        ? await this.#furniture(page)
        : new Set<string>()
    return this.#keep(page, {
      version: VERSION,
      width: size.width,
      height: size.height,
      blocks: layOut(
        words,
        { ...size, first: page === 0, furniture },
        regions?.map((region) => ({
          kind: region.kind,
          x: region.x * size.width,
          y: region.y * size.height,
          w: region.w * size.width,
          h: region.h * size.height,
        })) ?? null
      ),
      source,
      by: regions === null ? "geometry" : "model",
    })
  }

  /** Keeps what was made of a page, without what only the making needed. */
  #keep(page: number, analysis: PageAnalysis): PageAnalysis {
    for (const { words } of analysis.blocks.flatMap((block) => block.lines)) {
      for (const word of words) {
        delete word.font
        delete (word as Marked).mark
      }
    }
    if (this.id !== null) {
      void keepPage(this.id, page, analysis).catch(() => undefined)
    }
    return analysis
  }

  /**
   * The first page from `page` on that has anything to read, with its text,
   * or the last one up to it.
   */
  async #readable(
    page: number,
    until: number,
    way: 1 | -1 = 1
  ): Promise<{ page: number; text: PageText } | null> {
    for (
      let at = page;
      at >= 0 && at < this.pages && baseOf(at) < until;
      at += way
    ) {
      // oxlint-disable-next-line no-await-in-loop -- Page after page.
      const text = await this.textOf(at)
      if (/[\p{L}\p{N}]/u.test(text.spoken)) {
        return { page: at, text }
      }
    }
    return null
  }

  /**
   * Reads the document aloud from a place in it, to its end or to `until`,
   * each page's text handed to the player as the one before it runs out.
   * Call the player's `unlock` first, in the press that asks for the
   * reading: the page it starts on may still have to be made into text.
   */
  async read(player: SpeechPlayer, from: number, until = this.end) {
    const token = ++this.#readingToken
    const start = Math.min(Math.max(0, from), this.end)
    let page = Math.min(pageOf(start), this.pages - 1)
    let text = await this.textOf(page)
    let local = start - baseOf(page)
    if (local >= text.spoken.length || !/[\p{L}\p{N}]/u.test(text.spoken)) {
      // Nothing left on that page: from the top of the next that has text.
      const next = await this.#readable(page + 1, until)
      if (next === null) {
        return
      }
      ;({ page, text } = next)
      local = 0
    }
    if (token !== this.#readingToken || this.#closed) {
      return
    }
    const cut = (at: number, spoken: string) =>
      until < baseOf(at) + spoken.length
        ? spoken.slice(0, Math.max(0, until - baseOf(at)))
        : spoken
    const next = async (base: number): Promise<Part | null> => {
      const found = await this.#readable(pageOf(base) + 1, until)
      if (found === null) {
        return null
      }
      this.#prepare(found.page)
      return {
        text: cut(found.page, found.text.spoken),
        base: baseOf(found.page),
      }
    }
    const before = {
      next,
      part: async (base: number): Promise<Part | null> => {
        const found = await this.#readable(pageOf(base) - 1, until, -1)
        return found === null
          ? null
          : { text: found.text.spoken, base: baseOf(found.page) }
      },
    }
    const spoken = cut(page, text.spoken)
    this.#prepare(page)
    player.read(
      spoken,
      { start: Math.min(local, spoken.length), end: spoken.length },
      { base: baseOf(page), before, ...(until > baseOf(page + 1) && { next }) }
    )
  }

  // Makes the pages after one ready while it is read.
  #prepare(page: number) {
    for (let ahead = 1; ahead <= AHEAD; ahead++) {
      if (page + ahead < this.pages) {
        void this.analysis(page + ahead).catch(() => undefined)
      }
    }
  }

  outline(): Promise<OutlineEntry[]> {
    return this.pdf.outline()
  }

  links(page: number): Promise<PageLink[]> {
    return this.pdf.links(page)
  }

  close() {
    this.#closed = true
    this.#readingToken++
    this.pdf.close()
  }
}
