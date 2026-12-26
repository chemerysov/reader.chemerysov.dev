// A book that is open: a long document in sections, shown one at a time and
// read one after another. Every place in it is its section's base and a
// place in that section's spoken text, as a page's is in a PDF.

import type { Section } from "@/import"
import { type Said, saysTheSame, spokenOf } from "@/lib/document"
import { baseOf, pageOf as sectionOf } from "@/pdf/types"
import type { Part, SpeechPlayer } from "@/speech/speech-player"

export { baseOf, sectionOf }

const READABLE = /[\p{L}\p{N}]/u

export class BookDocument {
  readonly sections: Section[]
  /** The entry of the library it is kept as, if it is kept. */
  readonly id: number | null
  #said: Said
  #spoken = new Map<number, string>()
  // How much of the book's text comes before each section.
  #before: number[] = []
  #length = 0

  /** `said` is what the reader has it read beside its running text. */
  constructor(sections: Section[], id: number | null, said: Said) {
    this.#said = said
    this.sections = sections
    this.id = id
    for (const section of sections) {
      this.#before.push(this.#length)
      this.#length += section.text.length
    }
  }

  /** Sets anew what is read of it, and tells whether that is another text. */
  setSaid(said: Said): boolean {
    const same = saysTheSame(this.#said, said)
    this.#said = said
    if (!same) {
      this.#spoken.clear()
    }
    return !same
  }

  /** Where the book's text ends. */
  get end(): number {
    return baseOf(this.sections.length)
  }

  /** What is read of a section. */
  spoken(index: number): string {
    let spoken = this.#spoken.get(index)
    if (spoken === undefined) {
      spoken = spokenOf(this.sections[index]?.text ?? "", this.#said)
      this.#spoken.set(index, spoken)
      // A reading needs the section it is in and the one after it.
      if (this.#spoken.size > 8) {
        this.#spoken.delete(this.#spoken.keys().next().value!)
      }
    }
    return spoken
  }

  /** How much of the book lies before a place, from 0 to 1. */
  share(place: number): number {
    const index = Math.min(sectionOf(place), this.sections.length - 1)
    const spoken = this.spoken(index)
    const within =
      spoken.length > 0 ? (place - baseOf(index)) / spoken.length : 0
    return (
      ((this.#before[index] ?? 0) +
        Math.min(1, within) * (this.sections[index]?.text.length ?? 0)) /
      Math.max(1, this.#length)
    )
  }

  /** The sections its contents list, each with where it is. */
  contents(): { title: string; depth: number; section: number }[] {
    return this.sections.flatMap((section, index) =>
      section.continued
        ? []
        : [{ title: section.title, depth: section.depth, section: index }]
    )
  }

  // The first section from `index` on that has anything to read, or the last
  // one up to it.
  #readable(index: number, until: number, way: 1 | -1 = 1): number | null {
    for (
      let at = index;
      at >= 0 && at < this.sections.length && baseOf(at) < until;
      at += way
    ) {
      if (READABLE.test(this.spoken(at))) {
        return at
      }
    }
    return null
  }

  /**
   * Reads the book aloud from a place in it, to its end or to `until`, each
   * section handed to the player as the one before it runs out.
   */
  read(player: SpeechPlayer, from: number, until = this.end) {
    const start = Math.min(Math.max(0, from), this.end)
    let index = Math.min(sectionOf(start), this.sections.length - 1)
    let local = start - baseOf(index)
    if (
      local >= this.spoken(index).length ||
      !READABLE.test(this.spoken(index))
    ) {
      const next = this.#readable(index + 1, until)
      if (next === null) {
        return
      }
      index = next
      local = 0
    }
    const cut = (at: number) => {
      const spoken = this.spoken(at)
      return until < baseOf(at) + spoken.length
        ? spoken.slice(0, Math.max(0, until - baseOf(at)))
        : spoken
    }
    const next = (base: number): Promise<Part | null> => {
      const found = this.#readable(sectionOf(base) + 1, until)
      return Promise.resolve(
        found === null ? null : { text: cut(found), base: baseOf(found) }
      )
    }
    const before = {
      next,
      part: (base: number): Promise<Part | null> => {
        const found = this.#readable(sectionOf(base) - 1, until, -1)
        return Promise.resolve(
          found === null
            ? null
            : { text: this.spoken(found), base: baseOf(found) }
        )
      },
    }
    const spoken = cut(index)
    player.read(
      spoken,
      { start: Math.min(local, spoken.length), end: spoken.length },
      {
        base: baseOf(index),
        before,
        ...(until > baseOf(index + 1) && { next }),
      }
    )
  }
}
