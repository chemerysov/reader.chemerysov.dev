// What the reader has set, kept in this browser between visits and shared
// between its tabs.

import { useSyncExternalStore } from "react"

import { findVoice, type VoiceRef } from "@/speech/catalog"
import { isLanguage } from "@/speech/languages"

import { atSide } from "./island"
import { DEFAULTS, type Settings } from "./settings-defaults"

export type { PageLayout, Settings, Theme, Typeface } from "./settings-defaults"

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
  | "floatingButtons"
  | "keepTexts"
  | "askRemove"
  | "readCaptions"
  | "readFootnotes"
  | "readTables"
  | "readReferences"
  | "readMarks"
  | "readParentheses"
  | "readBrackets"
  | "readFormulas"
  | "readCharts"
  | "readRunning"
  | "readPictures"
  | "readAround"
  | "readButtons"
  | "readHidden"

function place(value: unknown): Settings["buttonsPlace"] {
  if (!isRecord(value)) {
    return DEFAULTS.buttonsPlace
  }
  const { x, y } = value
  return Number.isFinite(x) && Number.isFinite(y)
    ? atSide({ x: Number(x), y: Number(y) })
    : DEFAULTS.buttonsPlace
}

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
  // What was kept before everything was read by default says nothing of
  // whether the reader wants what was left out then.
  const told = (key: Flag): boolean =>
    "readPictures" in value ? flag(key) : DEFAULTS[key]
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
    floatingButtons: flag("floatingButtons"),
    buttonsPlace: place(value["buttonsPlace"]),
    keepTexts: flag("keepTexts"),
    askRemove: flag("askRemove"),
    pageLayout:
      oneOf(value["pageLayout"], ["auto", "model", "geometry"]) ?? "auto",
    readCaptions: flag("readCaptions"),
    readFootnotes: told("readFootnotes"),
    // Tables were left out until they could be read cell by cell: what was
    // kept before then says nothing of whether the reader wants them.
    readTables: "readMarks" in value ? flag("readTables") : DEFAULTS.readTables,
    readReferences: told("readReferences"),
    readMarks: told("readMarks"),
    // One switch was for both kinds of bracket until 27 December 2026.
    readParentheses: flag(
      "readParentheses" in value ? "readParentheses" : "readBrackets"
    ),
    readBrackets: flag("readBrackets"),
    readFormulas: flag("readFormulas"),
    readCharts: flag("readCharts"),
    readRunning: flag("readRunning"),
    readPictures: flag("readPictures"),
    readAround: flag("readAround"),
    readButtons: flag("readButtons"),
    readHidden: flag("readHidden"),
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
