// When each word of a chunk is spoken, from the duration Kokoro gives each
// token of the chunk's phonemes, so that the page can follow along.

export type WordTiming = {
  /** Where the word is in the chunk's text. */
  start: number
  end: number
  /** When it is spoken, in seconds from the start of the chunk's audio. */
  from: number
  to: number
}

export type SpokenWord = { from: number; to: number; letters: number }

// Kokoro's tokens: 0 pads the ends, 16 is a space and 1 to 15 are
// punctuation; every other token is a sound of a word.
const PAD = 0
const SPACE = 16
const isSound = (id: number) => id !== PAD && id !== SPACE && id > 15

/** The words as spoken: runs of sounds between spaces and punctuation. */
export function spokenWords(
  ids: ArrayLike<number>,
  durations: ArrayLike<number>,
  durationsPerSecond: number
): SpokenWord[] {
  // Counted in whole durations, and turned into seconds at the end, so that
  // no rounding builds up.
  const words: SpokenWord[] = []
  let units = 0
  let word: SpokenWord | null = null
  for (let i = 0; i < ids.length; i++) {
    const length = durations[i] ?? 0
    if (isSound(ids[i] ?? PAD)) {
      if (word === null) {
        word = { from: units, to: units, letters: 0 }
        words.push(word)
      }
      word.letters++
      word.to = units + length
    } else {
      word = null
    }
    units += length
  }
  return words.map((spoken) => ({
    from: spoken.from / durationsPerSecond,
    to: spoken.to / durationsPerSecond,
    letters: spoken.letters,
  }))
}

/** The sounds of each word as spoken, in the order of `spokenWords`. */
export function soundsOfWords(ids: ArrayLike<number>): number[][] {
  const words: number[][] = []
  let open = false
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i] ?? PAD
    if (isSound(id)) {
      if (!open) {
        words.push([])
      }
      words.at(-1)!.push(id)
    }
    open = isSound(id)
  }
  return words
}

type WrittenWord = { start: number; end: number; letters: number }

const segmenter = new Intl.Segmenter("en", { granularity: "word" })

function writtenWords(text: string): WrittenWord[] {
  return [...segmenter.segment(text)]
    .filter((segment) => segment.isWordLike)
    .map((segment) => ({
      start: segment.index,
      end: segment.index + segment.segment.length,
      letters: segment.segment.length,
    }))
}

/**
 * Pairs the words of the text with the words as spoken. When there are as
 * many of each, they pair in order. Otherwise, as when "$5" is spoken as
 * "five dollars", each written word takes the share of the speech that its
 * letters are of the text's, measured along the spoken letters, so that
 * pauses stay where Kokoro put them.
 */
export function alignWords(text: string, spoken: SpokenWord[]): WordTiming[] {
  const written = writtenWords(text)
  if (written.length === 0 || spoken.length === 0) {
    return []
  }
  if (written.length === spoken.length) {
    return written.map((word, i) => ({
      start: word.start,
      end: word.end,
      from: spoken[i]!.from,
      to: spoken[i]!.to,
    }))
  }

  const writtenLetters = written.reduce((sum, word) => sum + word.letters, 0)
  const spokenLetters = spoken.reduce((sum, word) => sum + word.letters, 0)
  // The time at which the given number of spoken letters has been said. At a
  // boundary between words a start takes the next word's beginning and an
  // end the previous word's end, so that neither covers the pause.
  const timeAt = (letters: number, edge: "start" | "end") => {
    let counted = 0
    for (const word of spoken) {
      const inWord = letters - counted
      if (edge === "start" ? inWord < word.letters : inWord <= word.letters) {
        return (
          word.from +
          (Math.max(0, inWord) / word.letters) * (word.to - word.from)
        )
      }
      counted += word.letters
    }
    return spoken.at(-1)!.to
  }

  let done = 0
  return written.map((word) => {
    const from = timeAt((done / writtenLetters) * spokenLetters, "start")
    done += word.letters
    const to = timeAt((done / writtenLetters) * spokenLetters, "end")
    return { start: word.start, end: word.end, from, to }
  })
}

/** What stands between two spaces of a text, and its sounds said alone. */
export type Piece = { start: number; end: number; sounds: number[] }

// Letters and plain punctuation, as opposed to figures, signs and hyphens,
// which may be spoken as more words than are written, or as fewer.
const PLAIN = /^[\p{L}\p{M}\s.,;:!?'"‘’“”()…–—]*$/u

/**
 * Whether the words of a text cannot simply be paired in order with those
 * spoken, and its pieces have to be told apart by their sounds.
 */
export const needsPieces = (text: string, spoken: SpokenWord[]): boolean =>
  spoken.length > 0 &&
  (!PLAIN.test(text) || writtenWords(text).length !== spoken.length)

/** Where the pieces of a text are. */
export const piecesOf = (text: string): { start: number; end: number }[] =>
  Array.from(text.matchAll(/\S+/g), (match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }))

// Marks of stress and length, by which the same word may differ.
const STRESS = new Set([156, 157, 158])
// A sound that is left out or added, where another in its place counts 1.
const GAP = 0.75

/**
 * The piece that each spoken word belongs to: the sounds of the pieces, said
 * alone, are laid along the sounds as spoken where they fit best, and a word
 * goes to the piece that most of its sounds fell to.
 */
function ownersOf(words: number[][], pieces: Piece[]): number[] {
  const spoken = words.flatMap((sounds, word) =>
    sounds
      .filter((sound) => !STRESS.has(sound))
      .map((sound) => ({ sound, word }))
  )
  const alone = pieces.flatMap(({ sounds }, piece) =>
    sounds
      .filter((sound) => !STRESS.has(sound))
      .map((sound) => ({ sound, piece }))
  )
  const width = alone.length + 1
  const costs = new Float64Array((spoken.length + 1) * width)
  for (let j = 1; j < width; j++) {
    costs[j] = j * GAP
  }
  for (let i = 1; i <= spoken.length; i++) {
    costs[i * width] = i * GAP
    for (let j = 1; j < width; j++) {
      const differs = spoken[i - 1]!.sound === alone[j - 1]!.sound ? 0 : 1
      costs[i * width + j] = Math.min(
        costs[(i - 1) * width + j - 1]! + differs,
        costs[(i - 1) * width + j]! + GAP,
        costs[i * width + j - 1]! + GAP
      )
    }
  }
  const votes = words.map(() => new Map<number, number>())
  let i = spoken.length
  let j = alone.length
  while (i > 0 && j > 0) {
    const cost = costs[i * width + j]!
    const differs = spoken[i - 1]!.sound === alone[j - 1]!.sound ? 0 : 1
    if (cost === costs[(i - 1) * width + j - 1]! + differs) {
      const cast = votes[spoken[i - 1]!.word]!
      const { piece } = alone[j - 1]!
      cast.set(piece, (cast.get(piece) ?? 0) + (differs === 0 ? 1 : 0.25))
      i--
      j--
    } else if (cost === costs[(i - 1) * width + j]! + GAP) {
      i--
    } else {
      j--
    }
  }
  let last = 0
  return votes.map((cast) => {
    let most = 0
    let owner = last
    // From the last piece to the first, so that the first of two wins.
    for (const [piece, count] of cast) {
      if (piece >= last && count >= most) {
        most = count
        owner = piece
      }
    }
    last = owner
    return owner
  })
}

/**
 * When each word of a text is spoken where the words written and spoken are
 * not the same, as "1930" and "stretched-out": each piece of the text takes
 * the spoken words that sound like it, so that what is said otherwise than
 * it is written puts no other word out of its time.
 */
export function alignPieces(
  text: string,
  spoken: SpokenWord[],
  words: number[][],
  pieces: Piece[]
): WordTiming[] {
  const said = pieces.filter(({ sounds }) => sounds.length > 0)
  if (said.length === 0 || spoken.length === 0) {
    return alignWords(text, spoken)
  }
  const owners = ownersOf(words, said)
  const owned = new Set(owners)
  const timings: WordTiming[] = []
  // Pieces without a spoken word of their own share those of the piece
  // before, or, at the start, of the one after.
  let from = 0
  while (from < said.length) {
    let to = from + 1
    let has = owned.has(from)
    while (to < said.length && !(has && owned.has(to))) {
      has ||= owned.has(to)
      to++
    }
    const start = said[from]!.start
    const part = text.slice(start, said[to - 1]!.end)
    const [first, end] = [from, to]
    const own = spoken.filter(
      (_, word) => owners[word]! >= first && owners[word]! < end
    )
    for (const timing of alignWords(part, own)) {
      timings.push({
        ...timing,
        start: timing.start + start,
        end: timing.end + start,
      })
    }
    from = to
  }
  return timings
}
