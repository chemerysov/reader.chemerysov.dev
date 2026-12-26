// What the reader has set, kept in this browser between visits and shared
// between its tabs.

import { useSyncExternalStore } from "react"

import {
  DEFAULT_VOICE,
  type Device,
  findVoice,
  type VoiceRef,
} from "@/speech/catalog"
import { isLanguage, type Language } from "@/speech/languages"

import { handheld } from "./device"

export type Theme = "system" | "light" | "dark"
export type Typeface = "sans" | "serif"
/**
 * What tells the parts of a PDF's pages apart: the layout model, geometry
 * alone, or whichever suits the device.
 */
export type PageLayout = "auto" | "model" | "geometry"

export type Settings = {
  /** The voice for every text whose language has none of its own. */
  voice: VoiceRef
  /** Voices chosen for texts in one language. */
  voices: Partial<Record<Language, VoiceRef>>
  /** The language of the texts, or "auto" to tell it from each. */
  language: Language | "auto"
  /** Where the models run. */
  device: Device | "auto"
  theme: Theme
  typeface: Typeface
  /** Lights up the word being heard, and the sentence around it. */
  highlightWord: boolean
  highlightSentence: boolean
  /** Keeps the line being read in sight. */
  follow: boolean
  /** Keeps the texts read in this browser's library. */
  keepTexts: boolean
  /** Asks before a text, a folder or a voice is removed. */
  askRemove: boolean
  pageLayout: PageLayout
  /** What of a PDF is read aloud beside its running text. */
  readCaptions: boolean
  readFootnotes: boolean
  readTables: boolean
  readReferences: boolean
  /** What of any text is read: the numbers that point to a note or a
   * source, and what stands in brackets. */
  readMarks: boolean
  readBrackets: boolean
}

export const DEFAULTS: Settings = {
  // A phone speaks Kitten's smallest model without falling behind; Kokoro
  // asks more of a processor than most of them have.
  voice: handheld ? { model: "kitten-nano", voice: "eleanor" } : DEFAULT_VOICE,
  voices: {},
  language: "auto",
  device: "auto",
  theme: "system",
  typeface: "sans",
  highlightWord: true,
  highlightSentence: true,
  follow: true,
  keepTexts: true,
  askRemove: true,
  pageLayout: "auto",
  readCaptions: true,
  readFootnotes: false,
  readTables: true,
  readReferences: false,
  readMarks: false,
  readBrackets: true,
}

const KEY = "reader-settings"

const oneOf = <T extends string>(
  value: unknown,
  options: readonly T[]
): T | null => options.find((option) => option === value) ?? null

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

function voiceRef(value: unknown): VoiceRef | null {
  if (!isRecord(value)) {
    return null
  }
  const { model, voice } = value
  const found =
    typeof model === "string" && typeof voice === "string"
      ? // The catalog may have dropped a voice since it was chosen.
        findVoice({ model, voice })
      : null
  return found === null
    ? null
    : { model: found.model.id, voice: found.voice.id }
}

type Flag =
  | "highlightWord"
  | "highlightSentence"
  | "follow"
  | "keepTexts"
  | "askRemove"
  | "readCaptions"
  | "readFootnotes"
  | "readTables"
  | "readReferences"
  | "readMarks"
  | "readBrackets"

/** Settings from what was stored, each kept only if it still makes sense. */
function parse(stored: string | null): Settings {
  let value: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(stored ?? "{}")
    if (isRecord(parsed)) {
      value = parsed
    }
  } catch {
    // Not what Reader wrote; the defaults stand.
  }
  const voices: Settings["voices"] = {}
  if (isRecord(value["voices"])) {
    for (const [language, ref] of Object.entries(value["voices"])) {
      const voice = voiceRef(ref)
      if (isLanguage(language) && voice !== null) {
        voices[language] = voice
      }
    }
  }
  const flag = (key: Flag): boolean => {
    const kept = value[key]
    return typeof kept === "boolean" ? kept : DEFAULTS[key]
  }
  const language = value["language"]
  return {
    voice: voiceRef(value["voice"]) ?? DEFAULTS.voice,
    voices,
    language:
      typeof language === "string" && isLanguage(language) ? language : "auto",
    device: oneOf(value["device"], ["auto", "webgpu", "wasm"]) ?? "auto",
    theme: oneOf(value["theme"], ["system", "light", "dark"]) ?? "system",
    typeface: oneOf(value["typeface"], ["sans", "serif"]) ?? "sans",
    highlightWord: flag("highlightWord"),
    highlightSentence: flag("highlightSentence"),
    follow: flag("follow"),
    keepTexts: flag("keepTexts"),
    askRemove: flag("askRemove"),
    pageLayout:
      oneOf(value["pageLayout"], ["auto", "model", "geometry"]) ?? "auto",
    readCaptions: flag("readCaptions"),
    readFootnotes: flag("readFootnotes"),
    // Tables were left out until they could be read cell by cell: what was
    // kept before then says nothing of whether the reader wants them.
    readTables: "readMarks" in value ? flag("readTables") : DEFAULTS.readTables,
    readReferences: flag("readReferences"),
    readMarks: flag("readMarks"),
    readBrackets: flag("readBrackets"),
  }
}

function read(): Settings {
  try {
    return parse(localStorage.getItem(KEY))
  } catch {
    // Storage can be off, as in some private windows.
    return DEFAULTS
  }
}

let current = read()
const listeners = new Set<() => void>()

function announce() {
  for (const listener of listeners) {
    listener()
  }
}

// A change made in another tab.
addEventListener("storage", (event) => {
  if (event.key === KEY || event.key === null) {
    current = read()
    announce()
  }
})

function set(changes: Partial<Settings>) {
  current = { ...current, ...changes }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    // The choice then lasts until the page closes.
  }
  // For ./public/theme.js, which the pages outside the app load too.
  dispatchEvent(new Event("reader-settings"))
  announce()
}

export const settings = {
  get: () => current,
  set,
  /** Back to how Reader starts out. */
  reset: () => set(DEFAULTS),
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}

export function useSettings(): Settings {
  return useSyncExternalStore(settings.subscribe, settings.get)
}
