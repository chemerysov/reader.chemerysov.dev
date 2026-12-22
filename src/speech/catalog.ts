// The speech models Reader can run and the voices of each. The app's voice
// picker, the guide page and the worker all read this one list.

import type { Language } from "./languages"

export type Device = "webgpu" | "wasm"

export type ModelId = "kokoro" | "kitten-nano" | "kitten-mini" | "supertonic"

export type Voice = {
  /** Unique within its model. */
  id: string
  name: string
  gender: "female" | "male"
  /** The languages it was trained to speak. */
  languages: readonly Language[]
  /** English as spoken in Britain rather than America. */
  british?: boolean
  /** A few words on how it sounds, where the model's makers give them. */
  note?: string
}

export type Model = {
  id: ModelId
  name: string
  maker: string
  /** Where the model's makers describe it. */
  url: string
  licence: { name: string; url: string }
  /** Millions of parameters. */
  parameters: number
  voices: readonly Voice[]
  /** Megabytes downloaded before the first reading. */
  download: (device: Device, language: Language) => number
  /** Whether it can run on the graphics card. */
  webgpu: boolean
  /**
   * Whether the model says when each sound is spoken, so that words light up
   * exactly as they are heard; otherwise their times are estimated.
   */
  timed: boolean
  /** One line for the picker. */
  summary: string
}

/** A voice of a model, as kept in settings. */
export type VoiceRef = { model: ModelId; voice: string }

const voice = (
  id: string,
  name: string,
  gender: "f" | "m",
  languages: readonly Language[],
  more: { british?: boolean; note?: string } = {}
): Voice => ({
  id,
  name,
  gender: gender === "f" ? "female" : "male",
  languages,
  ...more,
})

// Kokoro's voices, best first within each language, as graded by its maker.
const KOKORO: readonly Voice[] = [
  ...(
    [
      ["af_heart", "Heart", "f"],
      ["af_bella", "Bella", "f"],
      ["af_nicole", "Nicole", "f"],
      ["af_aoede", "Aoede", "f"],
      ["af_kore", "Kore", "f"],
      ["af_sarah", "Sarah", "f"],
      ["af_alloy", "Alloy", "f"],
      ["af_nova", "Nova", "f"],
      ["af_sky", "Sky", "f"],
      ["af_jessica", "Jessica", "f"],
      ["af_river", "River", "f"],
      ["am_fenrir", "Fenrir", "m"],
      ["am_michael", "Michael", "m"],
      ["am_puck", "Puck", "m"],
      ["am_echo", "Echo", "m"],
      ["am_eric", "Eric", "m"],
      ["am_liam", "Liam", "m"],
      ["am_onyx", "Onyx", "m"],
      ["am_adam", "Adam", "m"],
    ] as const
  ).map(([id, name, gender]) => voice(id, name, gender, ["en"])),
  ...(
    [
      ["bf_emma", "Emma", "f"],
      ["bf_isabella", "Isabella", "f"],
      ["bf_alice", "Alice", "f"],
      ["bf_lily", "Lily", "f"],
      ["bm_george", "George", "m"],
      ["bm_fable", "Fable", "m"],
      ["bm_lewis", "Lewis", "m"],
      ["bm_daniel", "Daniel", "m"],
    ] as const
  ).map(([id, name, gender]) =>
    voice(id, name, gender, ["en"], { british: true })
  ),
  voice("ef_dora", "Dora", "f", ["es"]),
  voice("em_alex", "Alex", "m", ["es"]),
  voice("ff_siwis", "Siwis", "f", ["fr"]),
  voice("hf_alpha", "Alpha", "f", ["hi"]),
  voice("hf_beta", "Beta", "f", ["hi"]),
  voice("hm_omega", "Omega", "m", ["hi"]),
  voice("hm_psi", "Psi", "m", ["hi"]),
  voice("if_sara", "Sara", "f", ["it"]),
  voice("im_nicola", "Nicola", "m", ["it"]),
  voice("pf_dora", "Dora", "f", ["pt"]),
  voice("pm_alex", "Alex", "m", ["pt"]),
]

// Kitten's English characters, which in Mini also speak five more languages.
const CHARACTERS = [
  ["eleanor", "Eleanor", "f", "Somber historian"],
  ["martha", "Martha", "f", "Weathered radio journalist"],
  ["serena", "Serena", "f", "Gentle yoga instructor"],
  ["iris", "Iris", "f", "Hushed museum guide"],
  ["grace", "Grace", "f", "Soothing nurse"],
  ["edith", "Edith", "f", "Soft-spoken grandmother"],
  ["diana", "Diana", "f", "Stern military officer"],
  ["otis", "Otis", "m", "Rumbling blues musician"],
  ["vincent", "Vincent", "m", "Hushed museum guide"],
  ["max", "Max", "m", "Energetic sports announcer"],
  ["danny", "Danny", "m", "Cheerful podcast host"],
] as const

/** Voices of one language, women first, from their names. */
function native(
  language: Language,
  women: readonly string[],
  men: readonly string[]
): Voice[] {
  const one = (gender: "f" | "m") => (name: string) =>
    voice(name.toLowerCase(), name, gender, [language])
  return [...women.map(one("f")), ...men.map(one("m"))]
}

const KITTEN_NANO: readonly Voice[] = [
  ...CHARACTERS.filter(([id]) => id !== "diana").map(
    ([id, name, gender, note]) => voice(id, name, gender, ["en"], { note })
  ),
  ...native("de", ["Anna", "Mia"], ["Lukas", "Paul"]),
  ...native("es", ["Sofia", "Elena"], ["Pablo", "Mateo"]),
  ...native("fr", ["Juliette"], ["Gabriel", "Nicolas"]),
  ...native("hi", ["Priya", "Ananya"], ["Arjun", "Vikram"]),
  ...native("it", ["Francesca"], ["Alessandro", "Giorgio", "Davide"]),
  ...native("pt", ["Juliana", "Larissa"], ["Gustavo", "Caio"]),
  ...native("ru", ["Olga", "Tatiana"], ["Sergei", "Alexei"]),
]

// Max and Danny speak English only; the others also German, Spanish, Italian,
// Portuguese and Russian.
const WIDE = ["en", "de", "es", "it", "pt", "ru"] as const
const KITTEN_MINI: readonly Voice[] = [
  ...CHARACTERS.map(([id, name, gender, note]) =>
    voice(id, name, gender, id === "max" || id === "danny" ? ["en"] : WIDE, {
      note,
    })
  ),
  ...native("de", ["Lena", "Greta"], ["Jonas", "Felix"]),
  ...native("es", ["Lucia", "Carmen"], ["Javier", "Diego"]),
  ...native(
    "fr",
    ["Camille", "Chloe", "Manon"],
    ["Louis", "Antoine", "Julien", "Mathis", "Etienne"]
  ),
  ...native("hi", ["Priya", "Ananya"], ["Arjun", "Vikram"]),
  ...native("it", ["Giulia", "Chiara"], ["Marco", "Luca"]),
  ...native("pt", ["Beatriz", "Camila"], ["Rafael", "Thiago"]),
  ...native("ru", ["Anastasia", "Natasha"], ["Dmitri", "Ivan"]),
  ...native("da", ["Freja"], ["Mads", "Rasmus"]),
  ...native("fi", ["Aino", "Helmi"], ["Eero", "Juho", "Ville"]),
  ...native("ko", ["Seoyeon"], ["Minjun", "Jihoon"]),
  ...native("nl", ["Sanne", "Fenna"], ["Daan", "Bram", "Joris"]),
  ...native("sv", ["Astrid", "Elsa"], ["Oskar"]),
  ...native("sw", ["Zawadi", "Neema"], ["Baraka", "Juma"]),
  ...native("tr", ["Elif", "Zeynep"], []),
]

// Megabytes of Kitten's voice packs, by language.
const NANO_VOICES: Partial<Record<Language, number>> = { en: 5.2, fr: 1.6 }
const MINI_VOICES: Partial<Record<Language, number>> = {
  en: 5.7,
  de: 6.8,
  es: 6.8,
  it: 6.8,
  pt: 6.8,
  ru: 6.8,
  fr: 4.2,
  fi: 2.6,
  nl: 2.6,
  hi: 2.1,
  sw: 2.1,
  da: 1.6,
  ko: 1.6,
  sv: 1.6,
  tr: 1,
}

// Every Supertonic voice speaks every one of its languages.
const SUPERTONIC_LANGUAGES = [
  "en",
  "ar",
  "bg",
  "cs",
  "da",
  "de",
  "el",
  "es",
  "et",
  "fi",
  "fr",
  "hi",
  "hr",
  "hu",
  "id",
  "it",
  "ja",
  "ko",
  "lt",
  "lv",
  "nl",
  "pl",
  "pt",
  "ro",
  "ru",
  "sk",
  "sl",
  "sv",
  "tr",
  "uk",
  "vi",
] as const satisfies readonly Language[]

const SUPERTONIC: readonly Voice[] = [
  ...["F1", "F2", "F3", "F4", "F5"].map((id, i) =>
    voice(id, `Female ${i + 1}`, "f", SUPERTONIC_LANGUAGES)
  ),
  ...["M1", "M2", "M3", "M4", "M5"].map((id, i) =>
    voice(id, `Male ${i + 1}`, "m", SUPERTONIC_LANGUAGES)
  ),
]

export const MODELS: readonly Model[] = [
  {
    id: "kokoro",
    name: "Kokoro",
    maker: "hexgrad",
    url: "https://huggingface.co/hexgrad/Kokoro-82M",
    licence: {
      name: "Apache 2.0",
      url: "https://huggingface.co/hexgrad/Kokoro-82M/blob/main/LICENSE",
    },
    parameters: 82,
    voices: KOKORO,
    download: (device) => (device === "webgpu" ? 326 : 93),
    webgpu: true,
    timed: true,
    summary: "The most natural English, with word-by-word highlighting.",
  },
  {
    id: "supertonic",
    name: "Supertonic 3",
    maker: "Supertone",
    url: "https://huggingface.co/Supertone/supertonic-3",
    licence: {
      name: "OpenRAIL-M",
      url: "https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE",
    },
    parameters: 99,
    voices: SUPERTONIC,
    download: () => 398,
    webgpu: true,
    timed: false,
    summary: "Thirty-one languages from one model, Ukrainian among them.",
  },
  {
    id: "kitten-mini",
    name: "Kitten TTS 2 Mini",
    maker: "KittenML",
    url: "https://huggingface.co/KittenML/kitten-tts-2-mini",
    licence: {
      name: "Apache 2.0",
      url: "https://www.apache.org/licenses/LICENSE-2.0",
    },
    parameters: 82,
    voices: KITTEN_MINI,
    download: (_, language) => Math.round(82.7 + (MINI_VOICES[language] ?? 2)),
    webgpu: false,
    timed: true,
    summary: "Fifteen languages and many characters in a modest download.",
  },
  {
    id: "kitten-nano",
    name: "Kitten TTS 2 Nano",
    maker: "KittenML",
    url: "https://huggingface.co/KittenML/kitten-tts-2-nano",
    licence: {
      name: "Apache 2.0",
      url: "https://www.apache.org/licenses/LICENSE-2.0",
    },
    parameters: 17,
    voices: KITTEN_NANO,
    download: (_, language) =>
      Math.round(17.4 + (NANO_VOICES[language] ?? 2.1)),
    webgpu: false,
    timed: true,
    summary: "The smallest and quickest, for phones and slow connections.",
  },
]

export const DEFAULT_VOICE: VoiceRef = { model: "kokoro", voice: "af_heart" }

export function modelOf(id: ModelId): Model {
  const model = MODELS.find((each) => each.id === id)
  if (model === undefined) {
    throw new Error(`No model ${id}.`)
  }
  return model
}

/** The voice a reference names, or null when the catalog has dropped it. */
export function findVoice(ref: {
  model: string
  voice: string
}): { model: Model; voice: Voice } | null {
  const model = MODELS.find((each) => each.id === ref.model)
  const found = model?.voices.find((each) => each.id === ref.voice)
  return model !== undefined && found !== undefined
    ? { model, voice: found }
    : null
}

/** The languages a model has a voice for. */
export function languagesOf(model: Model): Language[] {
  return [...new Set(model.voices.flatMap((each) => each.languages))]
}

/** A model's voices for a language, in the catalog's order. */
export function voicesFor(model: Model, language: Language): Voice[] {
  return model.voices.filter((each) => each.languages.includes(language))
}

/** The voices a reader has chosen. */
export type VoiceChoice = {
  /** For every text whose language has no voice of its own below. */
  voice: VoiceRef
  /** For texts in one language. */
  byLanguage: Partial<Record<Language, VoiceRef>>
}

/**
 * The voice that reads a text in a language: the one chosen for that
 * language, else the usual voice if it speaks it, else a voice of the same
 * model and sex that does. With none, the usual voice reads it as well as it
 * can, which `native` says.
 */
export function voiceFor(
  choice: VoiceChoice,
  language: Language
): { ref: VoiceRef; native: boolean } {
  const usual = findVoice(choice.voice) ?? findVoice(DEFAULT_VOICE)!
  const chosen = choice.byLanguage[language]
  const own = chosen === undefined ? null : findVoice(chosen)
  if (own?.voice.languages.includes(language) === true) {
    return { ref: { model: own.model.id, voice: own.voice.id }, native: true }
  }
  if (usual.voice.languages.includes(language)) {
    return {
      ref: { model: usual.model.id, voice: usual.voice.id },
      native: true,
    }
  }
  const kin = voicesFor(usual.model, language)
  const alike = kin.find((each) => each.gender === usual.voice.gender) ?? kin[0]
  return alike === undefined
    ? { ref: { model: usual.model.id, voice: usual.voice.id }, native: false }
    : { ref: { model: usual.model.id, voice: alike.id }, native: true }
}

/** The models with a voice for a language, in the catalog's order. */
export function modelsFor(language: Language): Model[] {
  return MODELS.filter((model) => voicesFor(model, language).length > 0)
}
