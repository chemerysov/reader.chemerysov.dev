// The texts kept in this browser, in IndexedDB: what the reader pasted or
// opened, and how far each was read.

import { Dexie, liveQuery, type Table } from "dexie"
import { useEffect, useState } from "react"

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
}

type Body = {
  id: number
  text: string
  /** Where in the spoken text the last reading stopped. */
  position: number
}

class Library extends Dexie {
  entries!: Table<Entry, number, Omit<Entry, "id">>
  bodies!: Table<Body, number>

  constructor() {
    super("reader")
    this.version(1).stores({ entries: "++id, updated", bodies: "id" })
  }
}

const library = new Library()

const TITLE_LENGTH = 80
const PREVIEW_LENGTH = 160

/** A text's first line, without the marks Markdown puts on a heading. */
export function titleOf(text: string): string {
  const line = text.trim().split("\n", 1)[0] ?? ""
  const title = line.replace(/^[#>\-*\s]+/, "").replace(/[*_`]/g, "")
  return title.length > TITLE_LENGTH
    ? `${title.slice(0, TITLE_LENGTH).trimEnd()}…`
    : title
}

function describe(text: string) {
  const trimmed = text.trim()
  const rest = trimmed.slice(trimmed.indexOf("\n") + 1)
  return {
    title: titleOf(text) || "Untitled",
    preview: (trimmed.includes("\n") ? rest : "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, PREVIEW_LENGTH),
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

/** A kept text and where its last reading stopped, or null if it is gone. */
export async function openText(
  id: number
): Promise<{ text: string; position: number } | null> {
  const body = await library.bodies.get(id)
  return body === undefined
    ? null
    : { text: body.text, position: body.position }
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

export async function removeText(id: number) {
  await library.transaction("rw", library.entries, library.bodies, async () => {
    await library.entries.delete(id)
    await library.bodies.delete(id)
  })
}

export async function removeAllTexts() {
  await library.transaction("rw", library.entries, library.bodies, async () => {
    await library.entries.clear()
    await library.bodies.clear()
  })
}

/** Every kept text, as one file to save. */
export async function exportTexts(): Promise<string> {
  // oxlint-disable-next-line unicorn/no-array-reverse -- Dexie's own, of a query.
  const entries = await library.entries.orderBy("updated").reverse().toArray()
  const bodies = await library.bodies.bulkGet(entries.map((entry) => entry.id))
  return JSON.stringify(
    entries.map((entry, i) => ({
      title: entry.title,
      created: new Date(entry.created).toISOString(),
      updated: new Date(entry.updated).toISOString(),
      text: bodies[i]?.text ?? "",
    })),
    null,
    2
  )
}

/** The kept texts, the latest first, and again whenever they change. */
export function useEntries(): Entry[] | null {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  useEffect(() => {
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

// The text that was open, so that a reload brings it back.
const OPEN = "reader-open"

export const openEntry = {
  get(): number | null {
    try {
      const id = Number(localStorage.getItem(OPEN))
      return Number.isInteger(id) && id > 0 ? id : null
    } catch {
      return null
    }
  },
  set(id: number | null) {
    try {
      if (id === null) {
        localStorage.removeItem(OPEN)
      } else {
        localStorage.setItem(OPEN, String(id))
      }
    } catch {
      // Storage is off; the text is then not brought back.
    }
  },
}
