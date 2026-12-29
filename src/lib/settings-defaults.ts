// What the reader can set, and how Reader starts out.

import { DEFAULT_VOICE, type Device, type VoiceRef } from "@/speech/catalog"
import type { Language } from "@/speech/languages"

import { handheld } from "./device"
import type { Place } from "./island"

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
  /** On a phone, whether a pill at a side of the text takes the bar's place
   * while the voice speaks, and where it was left. */
  floatingButtons: boolean
  buttonsPlace: Place
  /** Keeps the texts read in this browser's library. */
  keepTexts: boolean
  /** Asks before a text, a folder or a voice is removed. */
  askRemove: boolean
  pageLayout: PageLayout
  /** What of a text is read aloud beside its running text. All of it is, and
   * what the reader does not want is switched off. */
  readCaptions: boolean
  readFootnotes: boolean
  readTables: boolean
  readReferences: boolean
  /** What of any text is read: the numbers that point to a note or a
   * source, what stands in ( ) and what stands in [ ]. */
  readMarks: boolean
  readParentheses: boolean
  readBrackets: boolean
  readFormulas: boolean
  /** Charts, by their labels and figures. */
  readCharts: boolean
  /** The running heads and feet of a PDF's pages, and their numbers. */
  readRunning: boolean
  /** The words that describe a picture. */
  readPictures: boolean
  /** What of a web page is read by the browser extension: what stands around
   * its text, its buttons, and what only opens under the mouse or a press. */
  readAround: boolean
  readButtons: boolean
  readHidden: boolean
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
  floatingButtons: true,
  buttonsPlace: { x: 1, y: 1 },
  keepTexts: true,
  askRemove: true,
  pageLayout: "auto",
  readCaptions: true,
  readFootnotes: true,
  readTables: true,
  readReferences: true,
  readMarks: true,
  readParentheses: true,
  readBrackets: true,
  readFormulas: true,
  readCharts: true,
  readRunning: true,
  readPictures: true,
  readAround: true,
  readButtons: true,
  readHidden: true,
}
