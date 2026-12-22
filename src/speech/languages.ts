// The languages Reader tells apart in a text (`./detect.ts`).

export type LanguageEntry = {
  name: string
  /** The script it is written in, as Unicode names it. */
  script: string
  /** franc's code for it, where a script is shared between languages. */
  franc?: string
  /** The eSpeak NG voice that pronounces it. */
  espeak: string
}

const TABLE = {
  en: { name: "English", script: "Latin", franc: "eng", espeak: "en-US" },
  es: { name: "Spanish", script: "Latin", franc: "spa", espeak: "es" },
  fr: { name: "French", script: "Latin", franc: "fra", espeak: "fr" },
  de: { name: "German", script: "Latin", franc: "deu", espeak: "de" },
  it: { name: "Italian", script: "Latin", franc: "ita", espeak: "it" },
  pt: { name: "Portuguese", script: "Latin", franc: "por", espeak: "pt-BR" },
  nl: { name: "Dutch", script: "Latin", franc: "nld", espeak: "nl" },
  pl: { name: "Polish", script: "Latin", franc: "pol", espeak: "pl" },
  cs: { name: "Czech", script: "Latin", franc: "ces", espeak: "cs" },
  sk: { name: "Slovak", script: "Latin", franc: "slk", espeak: "sk" },
  sv: { name: "Swedish", script: "Latin", franc: "swe", espeak: "sv" },
  da: { name: "Danish", script: "Latin", franc: "dan", espeak: "da" },
  nb: { name: "Norwegian", script: "Latin", franc: "nob", espeak: "nb" },
  fi: { name: "Finnish", script: "Latin", franc: "fin", espeak: "fi" },
  et: { name: "Estonian", script: "Latin", franc: "ekk", espeak: "et" },
  lv: { name: "Latvian", script: "Latin", franc: "lvs", espeak: "lv" },
  lt: { name: "Lithuanian", script: "Latin", franc: "lit", espeak: "lt" },
  hu: { name: "Hungarian", script: "Latin", franc: "hun", espeak: "hu" },
  ro: { name: "Romanian", script: "Latin", franc: "ron", espeak: "ro" },
  hr: { name: "Croatian", script: "Latin", franc: "hrv", espeak: "hr" },
  sl: { name: "Slovenian", script: "Latin", franc: "slv", espeak: "sl" },
  ca: { name: "Catalan", script: "Latin", franc: "cat", espeak: "ca" },
  tr: { name: "Turkish", script: "Latin", franc: "tur", espeak: "tr" },
  vi: { name: "Vietnamese", script: "Latin", franc: "vie", espeak: "vi" },
  id: { name: "Indonesian", script: "Latin", franc: "ind", espeak: "id" },
  sw: { name: "Swahili", script: "Latin", franc: "swh", espeak: "sw" },
  uk: { name: "Ukrainian", script: "Cyrillic", franc: "ukr", espeak: "uk" },
  ru: { name: "Russian", script: "Cyrillic", franc: "rus", espeak: "ru" },
  bg: { name: "Bulgarian", script: "Cyrillic", franc: "bul", espeak: "bg" },
  be: { name: "Belarusian", script: "Cyrillic", franc: "bel", espeak: "be" },
  sr: { name: "Serbian", script: "Cyrillic", franc: "srp", espeak: "sr" },
  mk: { name: "Macedonian", script: "Cyrillic", franc: "mkd", espeak: "mk" },
  kk: { name: "Kazakh", script: "Cyrillic", franc: "kaz", espeak: "kk" },
  ar: { name: "Arabic", script: "Arabic", franc: "arb", espeak: "ar" },
  fa: { name: "Persian", script: "Arabic", franc: "pes", espeak: "fa" },
  ur: { name: "Urdu", script: "Arabic", franc: "urd", espeak: "ur" },
  hi: { name: "Hindi", script: "Devanagari", espeak: "hi" },
  el: { name: "Greek", script: "Greek", espeak: "el" },
  he: { name: "Hebrew", script: "Hebrew", espeak: "he" },
  bn: { name: "Bengali", script: "Bengali", espeak: "bn" },
  ta: { name: "Tamil", script: "Tamil", espeak: "ta" },
  te: { name: "Telugu", script: "Telugu", espeak: "te" },
  th: { name: "Thai", script: "Thai", espeak: "th" },
  ka: { name: "Georgian", script: "Georgian", espeak: "ka" },
  hy: { name: "Armenian", script: "Armenian", espeak: "hy" },
  ko: { name: "Korean", script: "Hangul", espeak: "ko" },
  ja: { name: "Japanese", script: "Hiragana", espeak: "ja" },
  zh: { name: "Chinese", script: "Han", espeak: "cmn" },
} as const satisfies Record<string, LanguageEntry>

export type Language = keyof typeof TABLE

export const LANGUAGES: Record<Language, LanguageEntry> = TABLE

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The keys of the table are its languages.
export const LANGUAGE_CODES = Object.keys(TABLE) as Language[]

export function isLanguage(code: string): code is Language {
  return code in TABLE
}

/**
 * Languages in the order of their names. Not with `toSorted`, which Chrome
 * 109, the last for Windows 7 and 8, lacks; nor does the app use `toReversed`.
 */
export const byName = (codes: readonly Language[]): Language[] =>
  // oxlint-disable-next-line unicorn/no-array-sort -- A copy is sorted.
  [...codes].sort((a, b) => TABLE[a].name.localeCompare(TABLE[b].name))
