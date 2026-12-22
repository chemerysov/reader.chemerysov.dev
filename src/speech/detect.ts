// Tells which language a text is in: by the script its letters are in, then,
// where a script is shared, by letters only one language uses and by how
// often each run of three letters appears.

import { franc } from "franc"

import {
  type Language,
  LANGUAGE_CODES,
  type LanguageEntry,
  LANGUAGES,
} from "./languages"

// Japanese is written in three scripts; Katakana counts as its Hiragana.
const SCRIPTS = [
  ...new Set(Object.values(LANGUAGES).map((each) => each.script)),
]
const LETTERS = new Map(
  [...SCRIPTS, "Katakana"].map((script) => [
    script,
    new RegExp(`\\p{Script=${script}}`, "gu"),
  ])
)

function count(text: string, script: string): number {
  return text.match(LETTERS.get(script)!)?.length ?? 0
}

/** The script most of the text's letters are in, or null with no letters. */
export function scriptOf(text: string): string | null {
  const counts = new Map(SCRIPTS.map((script) => [script, count(text, script)]))
  // Any kana makes the Han beside it Japanese rather than Chinese.
  const kana = (counts.get("Hiragana") ?? 0) + count(text, "Katakana")
  if (kana > 0) {
    counts.set("Hiragana", kana + (counts.get("Han") ?? 0))
    counts.set("Han", 0)
  }
  let best: string | null = null
  let most = 0
  for (const [script, letters] of counts) {
    if (letters > most) {
      best = script
      most = letters
    }
  }
  return best
}

// Letters that one language of a shared script uses and its neighbours do not.
const TELLTALE: [RegExp, Language][] = [
  [/[іїєґ]/i, "uk"],
  [/[ыэё]/i, "ru"],
  [/ў/i, "be"],
  [/[ѓќѕ]/i, "mk"],
  [/[јљњћђџ]/i, "sr"],
  [/[әғқңөұүһ]/i, "kk"],
  [/[پچژگ]/, "fa"],
  [/[ٹڈڑںے]/, "ur"],
]

const BY_FRANC = new Map(
  LANGUAGE_CODES.flatMap((code) => {
    const entry: LanguageEntry = LANGUAGES[code]
    return entry.franc === undefined ? [] : [[entry.franc, code] as const]
  })
)

// franc reads no more than this many letters, and a text can open with a
// title or a name in another language.
const SAMPLE = 4000
// Under this many letters the count of three-letter runs says little.
const ENOUGH = 24

/**
 * The language a text is written in. A text too short to tell, or with no
 * letters, is taken to be in `fallback`, when that shares its script.
 */
export function detectLanguage(
  text: string,
  fallback: Language = "en"
): Language {
  const sample = text.slice(0, SAMPLE)
  const script = scriptOf(sample)
  if (script === null) {
    return fallback
  }
  const candidates = LANGUAGE_CODES.filter(
    (code) => LANGUAGES[code].script === script
  )
  const [only] = candidates
  if (candidates.length === 1 && only !== undefined) {
    return only
  }
  const letters = count(sample, script)
  const telltale = TELLTALE.filter(
    ([, language]) => LANGUAGES[language].script === script
  ).find(([letter]) => letter.test(sample))
  // A telltale letter settles a short text; a long one may only quote it.
  if (telltale !== undefined && letters < 400) {
    return telltale[1]
  }
  const usual = candidates.includes(fallback) ? fallback : candidates[0]!
  if (letters < ENOUGH) {
    return telltale?.[1] ?? usual
  }
  const found = BY_FRANC.get(
    franc(sample, { only: [...BY_FRANC.keys()], minLength: ENOUGH })
  )
  return found !== undefined && LANGUAGES[found].script === script
    ? found
    : (telltale?.[1] ?? usual)
}

/**
 * The language of one sentence of a text in `language`. A sentence in the
 * text's own script is taken to be in its language, since a sentence alone is
 * too short to tell related languages apart; one in another script is told
 * by that script.
 */
export function languageOfSentence(text: string, language: Language): Language {
  const script = scriptOf(text)
  if (script === null || script === LANGUAGES[language].script) {
    return language
  }
  // Japanese is mostly Han, so a Han sentence in it is Japanese too.
  if (language === "ja" && script === "Han") {
    return language
  }
  return detectLanguage(text, "en")
}
