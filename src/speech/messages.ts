// Messages between the page and the speech worker.

import type { Device, VoiceChoice } from "./catalog"
import type { Chunk } from "./chunks"
import type { Setup } from "./files"
import type { Language } from "./languages"
import type { Skips } from "./skips"
import type { WordTiming } from "./timing"

/** What the reader has set that decides how a text is spoken. */
export type Preferences = VoiceChoice & {
  /** The language of the texts, or "auto" to tell it from each text. */
  language: Language | "auto"
  /** What is shown but not said. */
  skips: Skips
}

export type ToWorker =
  /** The first message: where the models may run. */
  | { type: "start"; device: Device | "auto"; handheld: boolean }
  /**
   * Makes the reader's usual voice ready, if it is in this browser or
   * `download` allows fetching it.
   */
  | { type: "use"; preferences: Preferences; download: boolean }
  /** Asks which language a text is in. */
  | { type: "detect"; id: number; text: string }
  /**
   * Starts a reading of the text from `from` to `to`: makes the voice for
   * its language ready, downloading it if need be, and cuts it into chunks,
   * those before the reading included, so that they are counted.
   * A part after the first, as the next page of a document is, is cut into
   * chunks for the voice already speaking.
   */
  | {
      type: "read"
      requestId: number
      part: number
      text: string
      /** Where its chunks begin, which may be before the reading does. */
      counted: number
      from: number
      to: number
      preferences: Preferences
    }
  | {
      type: "generate"
      requestId: number
      index: number
      text: string
      language: Language
      runsOn: boolean
    }

export type EngineStatus =
  /** Its files are not in this browser, and nothing has asked for them. */
  "idle" | "loading" | "ready" | "error"

export type FromWorker =
  | {
      type: "status"
      status: EngineStatus
      /** What is loaded, loading, or would be. */
      setup: Setup
      /** Megabytes still to download, while idle. */
      megabytes: number
      /** How much of a download is done, from 0 to 1, while there is one. */
      progress: number | null
      message: string | null
    }
  | { type: "detected"; id: number; language: Language }
  | {
      type: "chunks"
      requestId: number
      /** Which part of the reading they are of, counted from 0. */
      part: number
      chunks: Chunk[]
      /** The language the text was taken to be in. */
      language: Language
      /** Whether the voice speaks that language, or only does its best. */
      native: boolean
    }
  | {
      type: "audio"
      requestId: number
      index: number
      samples: Float32Array<ArrayBuffer>
      sampleRate: number
      words: WordTiming[]
    }
  | { type: "failed"; requestId: number; index: number; message: string }
