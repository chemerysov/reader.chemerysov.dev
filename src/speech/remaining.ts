// How long what was read of a text took and what is left of it will take:
// an estimate, from the letters there are to say and how fast the voice has
// said those so far.

/** Seconds at the voice's own pace, at a speed of 1. */
export type Times = { read: number; left: number }

// What a voice says in a second before anything was heard of it, and how many
// letters of its own weigh as much as that guess.
const LETTERS_A_SECOND = 12
const GUESS = 300

// A character of these scripts is a syllable or a word, and a figure is a
// word too.
const LONG =
  /[\p{N}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
const LONG_LETTERS = 3
const LETTERS = /[\p{L}\p{N}]/gu

const count = (text: string, what: RegExp) => text.match(what)?.length ?? 0

/** How much there is to say in a text, in letters. */
export const lettersOf = (text: string) =>
  count(text, LETTERS) + (LONG_LETTERS - 1) * count(text, LONG)

/** What stands before a piece of a reading: its letters and its pauses. */
type Before = { letters: number; pauses: number }

export class Remaining {
  // Before each piece, and before the end.
  #before: Before[] = [{ letters: 0, pauses: 0 }]
  // What was heard of each voice, by its name.
  #heard = new Map<string, { letters: number; seconds: number }>()

  /** Takes the pieces of a reading, each with the pause before it. */
  begin(pieces: { text: string; pause: number }[]) {
    let letters = 0
    let pauses = 0
    this.#before = [{ letters, pauses }]
    for (const piece of pieces) {
      letters += lettersOf(piece.text)
      pauses += piece.pause
      this.#before.push({ letters, pauses })
    }
  }

  /** A voice has said a text in so many seconds. */
  hear(voice: string, text: string, seconds: number) {
    const heard = this.#heard.get(voice) ?? { letters: 0, seconds: 0 }
    this.#heard.set(voice, {
      letters: heard.letters + lettersOf(text),
      seconds: heard.seconds + seconds,
    })
  }

  /** The times on either side of the start of a piece. */
  at(index: number, voice: string): Times {
    const heard = this.#heard.get(voice) ?? { letters: 0, seconds: 0 }
    const letter =
      (GUESS / LETTERS_A_SECOND + heard.seconds) / (GUESS + heard.letters)
    const end = this.#before.at(-1)!
    const here = this.#before[index] ?? end
    return {
      read: here.letters * letter + here.pauses,
      left: (end.letters - here.letters) * letter + end.pauses - here.pauses,
    }
  }
}

/** A time to the minute, as "1h26m". */
export function formatTime(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  if (minutes === 0) {
    return "<1m"
  }
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours === 0 ? `${rest}m` : `${hours}h${String(rest).padStart(2, "0")}m`
}
