// Text to the sounds Kokoro and Kitten TTS are given. Both were trained on
// the phonemes of misaki (Apache-2.0, github.com/hexgrad/misaki), which
// writes each diphthong and affricate as one letter; eSpeak NG's output is
// rewritten the way misaki rewrites it. The English text is first put in
// words as kokoro-js does (Apache-2.0, github.com/hexgrad/kokoro).

import { straightened } from "./apostrophes"
import { withoutDot } from "./dots"
import { toPhonemes } from "./espeak/espeak"
import { detectLanguage } from "./detect"
import { type Language, LANGUAGES } from "./languages"

function year(match: string): string {
  const number = Number.parseInt(match.slice(0, 4), 10)
  if (number < 1100 || number > 2099 || number % 1000 < 10) {
    return match
  }
  const left = match.slice(0, 2)
  const right = Number.parseInt(match.slice(2, 4), 10)
  const suffix = match.endsWith("s") ? "s" : ""
  if (right === 0) {
    return `${left} hundred${suffix}`
  }
  return right < 10
    ? `${left} oh ${right}${suffix}`
    : `${left} ${right}${suffix}`
}

function time(match: string): string {
  const [hours = 0, minutes = 0] = match.split(":").map(Number)
  if (minutes === 0) {
    return `${hours} o'clock`
  }
  return minutes < 10 ? `${hours} oh ${minutes}` : `${hours} ${minutes}`
}

function money(match: string): string {
  const [unit, units, coin, coins] =
    match[0] === "$"
      ? ["dollar", "dollars", "cent", "cents"]
      : ["pound", "pounds", "penny", "pence"]
  const amount = match.slice(1)
  if (Number.isNaN(Number(amount))) {
    // "$5 million"
    return `${amount} ${units}`
  }
  if (!amount.includes(".")) {
    return `${amount} ${amount === "1" ? unit : units}`
  }
  const [whole = "", part = ""] = amount.split(".")
  const small = Number.parseInt(part.padEnd(2, "0"), 10)
  return `${whole} ${whole === "1" ? unit : units} and ${small} ${small === 1 ? coin : coins}`
}

function decimal(match: string): string {
  const [whole = "", part = ""] = match.split(".")
  return `${whole} point ${part.split("").join(" ")}`
}

/** English text with its figures and abbreviations put the way they are said. */
export function normalizeEnglish(text: string): string {
  return (
    text
      .replace(/\bD[Rr]\.(?= [A-Z])/g, "Doctor")
      .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, "Mister")
      .replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, "Miss")
      .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, "Mrs")
      .replace(/\betc\.(?! [A-Z])/gi, "etc")
      // "company 's", as text taken from a page may have it.
      .replace(/(\p{L})(?: ['’]|['’] )s\b/gu, "$1's")
      .replace(/\b(y)eah?\b/gi, "$1e'a")
      // A time of day, unless it is part of a longer run of figures.
      .replace(
        /\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g,
        (match, at: number, whole: string) =>
          whole[at - 1] === ":" ? match : time(match)
      )
      .replace(/\b\d{4}s?\b(?![.,:]\d)/g, year)
      .replace(/(\d),(?=\d{3}\b)/g, "$1")
      .replace(
        /[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi,
        money
      )
      .replace(/\d*\.\d+/g, decimal)
      .replace(/(\d)\s?[-–](?=\s?\d)/g, "$1 to ")
      .replace(/(\d)S/g, "$1 S")
      .replace(/([BCDFGHJ-NP-TV-Z])'?s\b/g, "$1'S")
      .replace(/(X')S\b/g, "$1s")
      // Initials are said letter by letter.
      .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (match) =>
        match.replace(/\./g, "-")
      )
      .replace(/([A-Z])\.(?=[A-Z])/gi, "$1-")
  )
}

/** Marks every language writes in its own way, put the way the models know. */
function normalize(text: string): string {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[«„]/g, "“")
    .replace(/»/g, "”")
    .replace(/[、，]/g, ", ")
    .replace(/[。।॥]/g, ". ")
    .replace(/！/g, "! ")
    .replace(/：/g, ": ")
    .replace(/；/g, "; ")
    .replace(/[？؟]/g, "? ")
    .replace(/،/g, ", ")
    .replace(/\s[-–]\s/g, " — ")
    .replace(/\s+/g, " ")
    .trim()
}

// What the models pause at; eSpeak NG leaves these out, so the text is cut
// at them and they are put back between its sounds.
const MARKS = /(?:\s*[;:,.!?¡¿—…"“”(){}[\]]+\s*)+/g

type Rule = readonly [from: string, to: string]

const apply = (text: string, rules: readonly Rule[]) =>
  rules.reduce((result, [from, to]) => result.replaceAll(from, to), text)

// eSpeak NG's marks that the models have no sound for, put as the nearest
// they do have (from Kitten TTS's own table).
const FOLD: readonly Rule[] = [
  ["\u032A", ""],
  ["\u0329", ""],
  ["\u030D", ""],
  ["\u032F", ""],
  ["ɭ", "l"],
  ["ɫ", "l"],
  ["ɵ", "ø"],
  ["ε", "ɛ"],
  ["g", "ɡ"],
]

const ENGLISH: readonly Rule[] = [
  ["ʔˌn\u0329", "ʔn"],
  ["ʔn\u0329", "ʔn"],
  ["a^ɪ", "I"],
  ["a^ʊ", "W"],
  ["d^ʒ", "ʤ"],
  ["e^ɪ", "A"],
  ["t^ʃ", "ʧ"],
  ["ɔ^ɪ", "Y"],
  ["ə^l", "ᵊl"],
  ["ʲo", "jo"],
  ["ʲə", "jə"],
  ["ʲ", ""],
  ["ɚ", "əɹ"],
  ["r", "ɹ"],
  ["x", "k"],
  ["ç", "k"],
  ["ɐ", "ə"],
  ["ɬ", "l"],
  ["\u0303", ""],
]

const AMERICAN: readonly Rule[] = [
  ["o^ʊ", "O"],
  ["ɜːɹ", "ɜɹ"],
  ["ɜː", "ɜɹ"],
  ["ː", ""],
]

const BRITISH: readonly Rule[] = [
  ["e^ə", "ɛː"],
  ["iə", "ɪə"],
  ["ə^ʊ", "Q"],
]

const OTHER: readonly Rule[] = [
  ["a^ɪ", "I"],
  ["a^ʊ", "W"],
  ["d^z", "ʣ"],
  ["d^ʒ", "ʤ"],
  ["e^ɪ", "A"],
  ["o^ʊ", "O"],
  ["ə^ʊ", "Q"],
  ["s^s", "S"],
  ["t^s", "ʦ"],
  ["t^ʃ", "ʧ"],
  ["ɔ^ɪ", "Y"],
]

function english(said: string, british: boolean): string {
  // kokoro-js's correction of how Americans say "ninety".
  const spoken = british
    ? said
    : said
        .replace(/(nˈa\^ɪn)ti(?!ː)/g, "$1di")
        // Not the end of a diphthong, as in "Himalayas".
        .replace(/(?<!\^)ɪə/g, "iə")
  return (
    apply(apply(spoken, british ? BRITISH : AMERICAN), ENGLISH)
      .replace(/e/g, "A")
      // A consonant that is a syllable by itself, as the "n" of "button".
      .replace(/(\S)\u0329/g, "ᵊ$1")
      .replaceAll("\u0329", "")
      .replace(/o/g, "ɔ")
      // The soft "t" of "getting" is one of a word, never of its end.
      .replace(/ɾ(?= |$)/g, "t")
      .replace(/ɾ/g, "T")
      .replace(/ʔ/g, "t")
      .replaceAll("^", "")
      // kokoro-js's corrections of eSpeak NG's English.
      .replace(/([a-zɹ])(hˈʌndɹɪd)/g, "$1 $2")
      .replace(/ z(?= |$)/g, "z")
      // An "r" that links to the next word, after one already written.
      .replace(/ɹɹ/g, "ɹ")
      // Small words that eSpeak NG says weaker than the models were taught.
      .replace(/(?<=^| )h[əɐ]z(?= |$)/g, british ? "haz" : "hæz")
      .replace(/(?<=^| )fəɹ(?= |$)/g, british ? "fəɹ" : "fɔɹ")
      .replace(/(?<=^| )([ˈˌ]?ɪnt)ʊ(?= |$)/g, "$1u")
      .replace(/(^| )ðɪ(?= |$)/g, "$1ði")
      // "I", also in "I'm", "what" and "when" always carry a light stress;
      // without it the models pass over "I".
      .replace(/(?<=^| )I(?=[mvld]?(?: |$))/g, "ˌI")
      .replace(/(?<=^| )w(?=(?:[ʌɒ]ts?|ɛn)(?: |$))/g, "wˌ")
      .replace(/ᵻ/g, british ? "ɪ" : "ə")
  )
}

// eSpeak NG writes some Mandarin sounds in its own letters, and each
// syllable's tone as a number, which the models have no sound for.
const MANDARIN: readonly Rule[] = [
  ["^h", "ʰ"],
  ["ts.h", "ʈʂʰ"],
  ["ts.", "ʈʂ"],
  ["s.", "ʂ"],
  ["z.", "ɻ"],
  ["i.", "ɨ"],
]

function other(spoken: string, language: Language): string {
  const said =
    language === "zh" ? apply(spoken, MANDARIN).replace(/\d/g, "") : spoken
  return apply(said, OTHER).replaceAll("^", "").replaceAll("-", "")
}

/** A stretch of the text in one language. */
type Run = { text: string; language: Language }

// Scripts a letter is looked for in, the commonest first.
const SCRIPT_OF_LETTER = [
  "Latin",
  "Cyrillic",
  "Han",
  "Hiragana",
  "Katakana",
  "Hangul",
  "Arabic",
  "Devanagari",
  "Greek",
  "Hebrew",
  "Bengali",
  "Tamil",
  "Telugu",
  "Thai",
  "Georgian",
  "Armenian",
].map((script) => [script, new RegExp(`\\p{Script=${script}}`, "u")] as const)

function scriptOfLetter(letter: string): string | null {
  if (!/\p{L}/u.test(letter)) {
    return null
  }
  const found = SCRIPT_OF_LETTER.find(([, test]) => test.test(letter))?.[0]
  return found === "Katakana" ? "Hiragana" : (found ?? null)
}

/**
 * The text cut where its script changes, so that a name in another alphabet
 * is said as its own language says it, not spelled out letter by letter.
 */
export function runsOf(text: string, language: Language): Run[] {
  const home = LANGUAGES[language].script
  const runs: Run[] = []
  let from = 0
  let at = 0
  let current = language
  let script: string | null = null
  // Where the letters now being passed began, and in which script.
  let word = 0
  const turn = (to: Language, start: number) => {
    if (to !== current) {
      if (start > from) {
        runs.push({ text: text.slice(from, start), language: current })
        from = start
      }
      current = to
    }
  }
  for (const letter of text) {
    const next = scriptOfLetter(letter)
    if (next !== null && next !== script) {
      word = at
      script = next
      if (next === home || (language === "ja" && next === "Hiragana")) {
        turn(language, word)
      } else if (language === "ja" && next === "Han") {
        // Japanese without its dictionary cannot read Han; Chinese reads
        // them, in its own way.
        turn("zh", word)
      } else {
        // The stretch in this script tells its language, not the one word.
        const kin =
          next === "Hiragana"
            ? "Hiragana}\\p{Script=Katakana}\\p{Script=Han"
            : next
        const stretch = new RegExp(
          `^(?:[\\p{Script=${kin}}]|[\\p{M}\\s'’-])+`,
          "u"
        ).exec(text.slice(at))
        turn(detectLanguage(stretch?.[0] ?? letter, "en"), word)
      }
    } else if (next === null && /\s/.test(letter)) {
      script = null
    }
    at += letter.length
  }
  if (text.length > from) {
    runs.push({ text: text.slice(from), language: current })
  }
  return runs
}

// "a" before a word in quotes or brackets, or one left out: a "fair" use. By
// itself, as the end of a stretch, it would be read as the letter.
const ARTICLE = /(?:^|\s)a\s*$/
const OPENS = /^(?:\s*(?:…|\.{3})|\s+["“([])/

// A small word that opens a sentence, "And" or "It", has a light stress where
// the models learnt it, but for these.
const CAPITAL = /^\s*\p{Lu}/u
const WEAK = /^\s*(?:the|an?|to|in)\b/i
// The first word, when it has no stress yet, up to its first vowel.
const UNSTRESSED =
  /^(?=[^\sˈˌ]+(?:\s|$))([^\sAIOQWYaiuæɑɒɔəɛɜɪʊʌ]*)(?=[AIOQWYaiuæɑɒɔəɛɜɪʊʌ])/

/** `goesOn` says that what is said goes on after the run without a stop. */
async function sounds(
  run: Run,
  british: boolean,
  goesOn: boolean
): Promise<string> {
  if (!/[\p{L}\p{N}]/u.test(run.text)) {
    return ""
  }
  const inEnglish = run.language === "en"
  const said = await toPhonemes(
    run.text,
    inEnglish && british ? "en" : LANGUAGES[run.language].espeak
  )
  const written = apply(
    inEnglish ? english(said, british) : other(said, run.language),
    FOLD
  )
  if (!inEnglish) {
    return written
  }
  const opened =
    CAPITAL.test(run.text) && !WEAK.test(run.text)
      ? written.replace(UNSTRESSED, "$1ˌ")
      : written
  return goesOn && ARTICLE.test(run.text)
    ? opened.replace(/[ˈˌ]?A$/, "ə")
    : opened
}

// The models were taught with sentences that end in a mark. Without one, as
// after a title or a cell of a table, they swallow the end of the last word:
// "Crito" is heard as "cree".
const CLOSED = /[;:,.!?…—)"”]$/

/**
 * The phonemes of a piece of text in a language, with its punctuation kept
 * for the model to pause at, and a mark at the end where the text has none: a
 * full stop, or a comma when its sentence goes on in the next piece.
 */
export async function phonemize(
  text: string,
  language: Language,
  british = false,
  runsOn = false
): Promise<string> {
  const written = withoutDot(straightened(text))
  const clean = normalize(
    language === "en" ? normalizeEnglish(written) : written
  )
  const parts: string[] = []
  let from = 0
  const speak = async (to: number, mark = "") => {
    const goesOn = OPENS.test(mark)
    const said: string[] = []
    for (const run of runsOf(clean.slice(from, to), language)) {
      // One after another: eSpeak NG speaks one language at a time.
      // oxlint-disable-next-line no-await-in-loop
      said.push(await sounds(run, british, goesOn))
    }
    parts.push(said.filter(Boolean).join(" "))
  }
  for (const mark of clean.matchAll(MARKS)) {
    // oxlint-disable-next-line no-await-in-loop
    await speak(mark.index, mark[0])
    parts.push(mark[0].replace(/[¡¿{}[\]]/g, ""))
    from = mark.index + mark[0].length
  }
  await speak(clean.length)
  const said = parts
    .join("")
    .replace(/\s+/g, " ")
    .replace(/ ([;:,.!?…])/g, "$1")
    .trim()
  return said === "" || CLOSED.test(said) ? said : said + (runsOn ? "," : ".")
}
