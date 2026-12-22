// The sounds Kokoro and Kitten TTS take, each with its number: the list both
// were trained with, from Kokoro's tokenizer and Kitten's vocab.json. The six
// that only Kitten knows are named below.

const SYMBOLS = [
  "",
  ";",
  ":",
  ",",
  ".",
  "!",
  "?",
  "ʕ",
  "ħ",
  "—",
  "…",
  '"',
  "(",
  ")",
  "“",
  "”",
  " ",
  "\u0303",
  "ʣ",
  "ʥ",
  "ʦ",
  "ʨ",
  "ᵝ",
  "ꭧ",
  "A",
  "I",
  "ˤ",
  "ʑ",
  "ʏ",
  "ʉ",
  "",
  "O",
  "",
  "Q",
  "",
  "S",
  "T",
  "",
  "",
  "W",
  "",
  "Y",
  "ᵊ",
  "a",
  "b",
  "c",
  "d",
  "e",
  "f",
  "",
  "h",
  "i",
  "j",
  "k",
  "l",
  "m",
  "n",
  "o",
  "p",
  "q",
  "r",
  "s",
  "t",
  "u",
  "v",
  "w",
  "x",
  "y",
  "z",
  "ɑ",
  "ɐ",
  "ɒ",
  "æ",
  "",
  "",
  "β",
  "ɔ",
  "ɕ",
  "ç",
  "",
  "ɖ",
  "ð",
  "ʤ",
  "ə",
  "",
  "ɚ",
  "ɛ",
  "ɜ",
  "",
  "",
  "ɟ",
  "",
  "ɡ",
  "",
  "",
  "",
  "",
  "",
  "",
  "ɥ",
  "",
  "ɨ",
  "ɪ",
  "ʝ",
  "",
  "",
  "",
  "",
  "",
  "",
  "ɯ",
  "ɰ",
  "ŋ",
  "ɳ",
  "ɲ",
  "ɴ",
  "ø",
  "",
  "ɸ",
  "θ",
  "œ",
  "",
  "",
  "ɹ",
  "",
  "ɾ",
  "ɻ",
  "",
  "ʁ",
  "ɽ",
  "ʂ",
  "ʃ",
  "ʈ",
  "ʧ",
  "",
  "ʊ",
  "ʋ",
  "",
  "ʌ",
  "ɣ",
  "ɤ",
  "",
  "χ",
  "ʎ",
  "",
  "",
  "",
  "ʒ",
  "ʔ",
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "ˈ",
  "ˌ",
  "ː",
  "",
  "",
  "",
  "ʰ",
  "",
  "ʲ",
  "",
  "",
  "",
  "",
  "↓",
  "",
  "→",
  "↗",
  "↘",
  "",
  "",
  "",
  "ᵻ",
]

const KITTEN_ONLY = new Set(["ʕ", "ħ", "ˤ", "ʑ", "ʏ", "ʉ"])

const IDS = new Map(
  SYMBOLS.flatMap((symbol, id) =>
    symbol === "" ? [] : [[symbol, id] as const]
  )
)

export type Vocabulary = "kokoro" | "kitten"

/** Pads the ends of what a model is given. */
export const PAD = 0
/** A space between words. */
export const SPACE = 16
/** The models take no more sounds than this at once. */
export const MAX_TOKENS = 510

/** Whether a token is a sound of a word, not a space, a mark or padding. */
export const isSound = (id: number) => id > SPACE

/**
 * The numbers of the sounds in a string of phonemes; what the model does not
 * know is left out.
 */
export function encode(phonemes: string, vocabulary: Vocabulary): number[] {
  const ids: number[] = []
  for (const symbol of phonemes) {
    const id = IDS.get(symbol)
    if (
      id !== undefined &&
      (vocabulary === "kitten" || !KITTEN_ONLY.has(symbol))
    ) {
      ids.push(id)
    }
  }
  return ids
}
