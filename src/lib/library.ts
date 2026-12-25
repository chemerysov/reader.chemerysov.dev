// The texts kept in this browser, in IndexedDB: what the reader pasted or
// opened, and how far each was read. A PDF is kept as its file, with what
// Reader has made of each of its pages so far; a book as its sections. The
// pictures of a text or a book are kept beside it, each under the name its
// Markdown gives.

import { Dexie, liveQuery, type Table } from "dexie"
import { useEffect, useState } from "react"

import type { Section } from "@/import"
import { givenTitle, nameOfFile } from "@/pdf/title"
import type { PageAnalysis } from "@/pdf/types"

/** A kept text, without the text itself, as the library lists it. */
export type Entry = {
  id: number
  title: string
  /** Its first words after the title. */
  preview: string
  /** How many characters it has. */
  length: number
  created: number
  updated: number
  /** Where the last reading stopped, as a share of the text from 0 to 1. */
  progress: number
  /** Set for a PDF, with how many pages it has, and for a book, with how
   *  many parts its contents list. */
  kind?: "pdf" | "book"
  pages?: number
}

type Body = {
  id: number
  text: string
  /** Where in the spoken text the last reading stopped. */
  position: number
}

/** The file of a PDF, as it was opened. */
type KeptFile = { id: number; file: Blob }

/** What was made of a page of a PDF. */
type KeptPage = { id: number; page: number; analysis: PageAnalysis }

/** A long document, as the sections it was cut into when it was opened. */
type KeptBook = { id: number; sections: Section[] }

/** A picture of a text or a book. */
type KeptPicture = { id: number; name: string; picture: Blob }

/** The pictures of a text or a book, by the names its Markdown gives. */
export type PictureFiles = Map<string, Blob>

class Library extends Dexie {
  entries!: Table<Entry, number, Omit<Entry, "id">>
  bodies!: Table<Body, number>
  files!: Table<KeptFile, number>
  pages!: Table<KeptPage, [number, number]>
  books!: Table<KeptBook, number>
  pictures!: Table<KeptPicture, [number, string]>

  constructor() {
    super("reader")
    this.version(1).stores({ entries: "++id, updated", bodies: "id" })
    this.version(2).stores({ files: "id", pages: "[id+page], id" })
    this.version(3).stores({ books: "id" })
    this.version(4).stores({ pictures: "[id+name], id" })
  }
}

const library = new Library()

const TITLE_LENGTH = 80
const PREVIEW_LENGTH = 160

// The pictures a text may open with, as a book opens with its cover: its
// title and its first words are looked for after them.
const PICTURES = /^(?:\s*!\[[^\]]*\]\([^)]*\))+/

/** A text's first line, without the marks Markdown puts on a heading. */
export function titleOf(text: string): string {
  const first = text.replace(PICTURES, "").trim().split("\n", 1)[0] ?? ""
  // The row a table opens with is named by its cells.
  const line = first.startsWith("|")
    ? first
        .split("|")
        .map((cell) => cell.trim())
        .filter((cell) => cell !== "")
        .join(", ")
    : first
  const title = line.replace(/^[#>\-*\s]+/, "").replace(/[*_`]/g, "")
  return title.length > TITLE_LENGTH
    ? `${title.slice(0, TITLE_LENGTH).trimEnd()}…`
    : title
}

// What Markdown puts at the start of a line, around words and in place of a
// line, and how it writes a link: a list of texts shows the words alone.
const LINE_MARKS = /^(?:[#>\-*+\s]|\d{1,3}[.)]\s|\[[ xX]\]\s)+/
const RULE = /^[\s|:\-*_=]+$/
const LINK = /!?\[([^\]]*)\]\([^)]*\)/g
const WORD_MARKS = /[*_`~|]/g

/** A text's first words after its title, without the marks of Markdown. */
export function previewOf(text: string): string {
  const trimmed = text.replace(PICTURES, "").trim()
  const end = trimmed.indexOf("\n")
  if (end === -1) {
    return ""
  }
  return trimmed
    .slice(end + 1)
    .split("\n")
    .filter((line) => !RULE.test(line))
    .map((line) =>
      line.replace(LINE_MARKS, "").replace(LINK, "$1").replace(WORD_MARKS, "")
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, PREVIEW_LENGTH)
}

function describe(text: string) {
  return {
    title: titleOf(text) || "Untitled",
    preview: previewOf(text),
    length: text.length,
  }
}

/** Keeps a text, as a new entry or in place of the entry `id`. */
export async function keepText(
  id: number | null,
  text: string
): Promise<number> {
  const now = Date.now()
  return library.transaction(
    "rw",
    library.entries,
    library.bodies,
    async () => {
      const before = id === null ? undefined : await library.entries.get(id)
      if (id === null || before === undefined) {
        const created = await library.entries.add({
          ...describe(text),
          created: now,
          updated: now,
          progress: 0,
        })
        await library.bodies.put({ id: created, text, position: 0 })
        return created
      }
      const body = await library.bodies.get(id)
      if (body?.text !== text) {
        await library.entries.update(id, { ...describe(text), updated: now })
        // An edit moves what follows it, so the place read to is kept only
        // where the text before it is unchanged.
        const position =
          body !== undefined &&
          text.slice(0, body.position) === body.text.slice(0, body.position)
            ? body.position
            : 0
        await library.bodies.put({ id, text, position })
      }
      return id
    }
  )
}

/** Keeps a PDF as a new entry, named `title`. */
export async function keepPdf(
  file: Blob,
  title: string,
  pages: number
): Promise<number> {
  const now = Date.now()
  return library.transaction(
    "rw",
    library.entries,
    library.bodies,
    library.files,
    async () => {
      const id = await library.entries.add({
        title: title.slice(0, TITLE_LENGTH),
        preview: "",
        length: file.size,
        created: now,
        updated: now,
        progress: 0,
        kind: "pdf",
        pages,
      })
      await library.bodies.put({ id, text: "", position: 0 })
      await library.files.put({ id, file })
      return id
    }
  )
}

/**
 * Names the PDFs kept under a title that says nothing, such as the name of
 * the file a browser printed them from, by the names of their own files.
 */
async function nameKeptPdfs(): Promise<void> {
  const unnamed = await library.entries
    .filter((entry) => entry.kind === "pdf" && givenTitle(entry.title) === null)
    .toArray()
  for (const entry of unnamed) {
    // oxlint-disable-next-line no-await-in-loop -- A few at most, once.
    const kept = await library.files.get(entry.id)
    if (kept?.file instanceof File && kept.file.name !== "") {
      const title = nameOfFile(kept.file.name).slice(0, TITLE_LENGTH)
      if (title !== entry.title) {
        // oxlint-disable-next-line no-await-in-loop -- A few at most, once.
        await library.entries.update(entry.id, { title })
      }
    }
  }
}

let naming: Promise<void> | null = null
/** Once in a visit, before anything kept is listed or opened. */
const named = () =>
  (naming ??= nameKeptPdfs().catch(() => {
    // A browser that keeps no database has nothing to name.
  }))

/** Keeps the pictures of a kept text or book. */
export async function keepPictures(id: number, pictures: PictureFiles) {
  // Not for an entry removed meanwhile.
  if (pictures.size > 0 && (await library.entries.get(id)) !== undefined) {
    await library.pictures.bulkPut(
      [...pictures].map(([name, picture]) => ({ id, name, picture }))
    )
  }
}

/** A picture of a kept text or book, or null if it is not there. */
export async function keptPicture(
  id: number,
  name: string
): Promise<Blob | null> {
  return (await library.pictures.get([id, name]))?.picture ?? null
}

/** Keeps a book as a new entry, with its pictures. */
export async function keepBook(
  title: string,
  author: string | null,
  sections: Section[],
  pictures: PictureFiles
): Promise<number> {
  const now = Date.now()
  return library.transaction(
    "rw",
    library.entries,
    library.bodies,
    library.books,
    library.pictures,
    async () => {
      const id = await library.entries.add({
        title: title.slice(0, TITLE_LENGTH),
        preview: author ?? "",
        length: sections.reduce((sum, section) => sum + section.text.length, 0),
        created: now,
        updated: now,
        progress: 0,
        kind: "book",
        pages: sections.filter((section) => !section.continued).length,
      })
      await library.bodies.put({ id, text: "", position: 0 })
      await library.books.put({ id, sections })
      await library.pictures.bulkPut(
        [...pictures].map(([name, picture]) => ({ id, name, picture }))
      )
      return id
    }
  )
}

export type Kept =
  | { kind: "text"; text: string; position: number }
  | { kind: "pdf"; file: Blob; title: string; position: number }
  | { kind: "book"; sections: Section[]; title: string; position: number }

/** A kept text and where its last reading stopped, or null if it is gone. */
export async function openText(id: number): Promise<Kept | null> {
  await named()
  const [entry, body] = await Promise.all([
    library.entries.get(id),
    library.bodies.get(id),
  ])
  if (entry === undefined || body === undefined) {
    return null
  }
  if (entry.kind === "book") {
    const book = await library.books.get(id)
    return book === undefined
      ? null
      : {
          kind: "book",
          sections: book.sections,
          title: entry.title,
          position: body.position,
        }
  }
  if (entry.kind !== "pdf") {
    return { kind: "text", text: body.text, position: body.position }
  }
  const kept = await library.files.get(id)
  return kept === undefined
    ? null
    : {
        kind: "pdf",
        file: kept.file,
        title: entry.title,
        position: body.position,
      }
}

/** Marks a kept text as just opened, which lists it first. */
export async function touch(id: number) {
  await library.entries.update(id, { updated: Date.now() })
}

/** What was made of a page of a kept PDF, if it was kept. */
export async function keptPage(
  id: number,
  page: number
): Promise<PageAnalysis | null> {
  return (await library.pages.get([id, page]))?.analysis ?? null
}

export async function keepPage(
  id: number,
  page: number,
  analysis: PageAnalysis
) {
  // Not for an entry removed while the page was being read.
  if ((await library.entries.get(id)) !== undefined) {
    await library.pages.put({ id, page, analysis })
  }
}

/** Forgets what was made of the pages of a PDF, or of every PDF. */
export async function forgetPages(id?: number) {
  await (id === undefined
    ? library.pages.clear()
    : library.pages.where("id").equals(id).delete())
}

/**
 * Notes where in a text the reading has come to, and what share of the text
 * that is.
 */
export async function keepPosition(
  id: number,
  position: number,
  progress: number
) {
  await library.transaction("rw", library.entries, library.bodies, async () => {
    await library.bodies.update(id, { position })
    await library.entries.update(id, { progress })
  })
}

const ALL = [
  "entries",
  "bodies",
  "files",
  "pages",
  "books",
  "pictures",
] as const

export async function removeText(id: number) {
  await library.transaction("rw", [...ALL], async () => {
    await library.entries.delete(id)
    await library.bodies.delete(id)
    await library.files.delete(id)
    await library.pages.where("id").equals(id).delete()
    await library.books.delete(id)
    await library.pictures.where("id").equals(id).delete()
  })
}

export async function removeAllTexts() {
  await library.transaction("rw", [...ALL], async () => {
    await Promise.all(ALL.map((table) => library[table].clear()))
  })
}

/** Every kept text and book, as one file to save. A PDF is its own file
 *  already. */
export async function exportTexts(): Promise<string> {
  const entries =
    // oxlint-disable-next-line unicorn/no-array-reverse -- Dexie's own, of a query.
    (await library.entries.orderBy("updated").reverse().toArray()).filter(
      (entry) => entry.kind !== "pdf"
    )
  const ids = entries.map((entry) => entry.id)
  const bodies = await library.bodies.bulkGet(ids)
  const books = await library.books.bulkGet(ids)
  return JSON.stringify(
    entries.map((entry, i) => ({
      title: entry.title,
      created: new Date(entry.created).toISOString(),
      updated: new Date(entry.updated).toISOString(),
      text:
        books[i]?.sections.map((section) => section.text).join("\n\n") ??
        bodies[i]?.text ??
        "",
    })),
    null,
    2
  )
}

/** The kept texts, the latest first, and again whenever they change. */
export function useEntries(): Entry[] | null {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  useEffect(() => {
    void named()
    const subscription = liveQuery(() =>
      // oxlint-disable-next-line unicorn/no-array-reverse -- Dexie's own, of a query.
      library.entries.orderBy("updated").reverse().toArray()
    ).subscribe({
      next: setEntries,
      // A browser that keeps no database has no library.
      error: () => setEntries([]),
    })
    return () => subscription.unsubscribe()
  }, [])
  return entries
}
