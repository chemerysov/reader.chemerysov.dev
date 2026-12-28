// Speaks the landing page from the recording made of it beforehand with
// Kokoro's voice Heart (`tools/narrate.mjs`), in place of a speech model, so
// that the app's own player reads the page as it reads any text.

import type { Setup } from "@/speech/files"
import type { ToWorker } from "@/speech/messages"
import type { StartSpeaker } from "@/speech/speaker"

import narration from "./narration.json"

const RECORDING = "/narration/landing.mp3"
const RATE = 24_000
// As loud as a sample is to count as sound, as in `tools/narrate.mjs`.
const SOUND = 0.02
const SETUP: Setup = {
  model: "kokoro",
  voice: "af_heart",
  language: "en",
  device: "webgpu",
}

/** The texts read, one an element, and the text they are read as. */
export const PIECES: readonly string[] = narration.pieces
const BETWEEN = "\n\n"
export const SPOKEN = PIECES.join(BETWEEN)
/** Where in that text each piece starts. */
export const STARTS: readonly number[] = PIECES.map((_, i) =>
  PIECES.slice(0, i).reduce(
    (sum, piece) => sum + piece.length + BETWEEN.length,
    0
  )
)

type Part = {
  start: number
  end: number
  /** When it is spoken, in seconds from the start of the recording. */
  from: number
  to: number
  words: { start: number; end: number; from: number; to: number }[]
}

const SENTENCES: readonly Part[] = narration.sentences.map((sentence) => {
  const at = STARTS[sentence.piece] ?? 0
  return {
    start: at + sentence.start,
    end: at + sentence.end,
    from: sentence.from,
    to: sentence.to,
    words: sentence.words.map(([start = 0, end = 0, from = 0, to = 0]) => ({
      start: at + start,
      end: at + end,
      from,
      to,
    })),
  }
})

/** The sentences from `from` to `to`, those cut by either end in part. */
function partsOf(from: number, to: number): Part[] {
  return SENTENCES.flatMap((sentence) => {
    if (from <= sentence.start && to >= sentence.end) {
      return [sentence]
    }
    const words = sentence.words.filter(
      (word) => word.start >= from && word.end <= to
    )
    const first = words[0]
    const last = words.at(-1)
    return first === undefined || last === undefined
      ? []
      : [
          {
            start: first.start,
            end: Math.min(to, sentence.end),
            from: first.from,
            to: last.to,
            words,
          },
        ]
  })
}

async function load(): Promise<Float32Array<ArrayBuffer>> {
  const file = await fetch(RECORDING)
  if (!file.ok) {
    throw new Error(`The recording did not arrive (${file.status}).`)
  }
  const decoded = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(
    await file.arrayBuffer()
  )
  const samples = decoded.getChannelData(0)
  // Safari leaves in a moment of silence that the MP3 begins with and other
  // browsers cut, so the times are counted from the first sound.
  const late =
    samples.findIndex((sample) => Math.abs(sample) >= SOUND) -
    Math.round(narration.sound * RATE)
  return samples.slice(Math.max(0, late))
}

let loaded: Promise<Float32Array<ArrayBuffer>> | null = null

export const startRecording: StartSpeaker = (hear) => {
  let parts: Part[] = []

  const status = (now: "loading" | "ready" | "error", message?: string) =>
    hear({
      type: "status",
      status: now,
      setup: SETUP,
      megabytes: 0,
      progress: null,
      message: message ?? null,
    })

  async function answer(message: ToWorker) {
    switch (message.type) {
      case "read": {
        status("loading")
        try {
          loaded ??= load()
          await loaded
        } catch (error) {
          // The next reading asks for it again.
          loaded = null
          status("error", String(error))
          return
        }
        status("ready")
        parts = [
          ...partsOf(message.counted, message.from),
          ...partsOf(message.from, message.to),
        ]
        hear({
          type: "chunks",
          requestId: message.requestId,
          part: message.part,
          chunks: parts.map(({ start, end }) => ({
            text: message.text.slice(start, end),
            start,
            language: "en",
            runsOn: false,
          })),
          language: "en",
          native: true,
        })
        return
      }
      case "generate": {
        const samples = await loaded
        const part = parts[message.index]
        if (samples === null || part === undefined) {
          return
        }
        hear({
          type: "audio",
          requestId: message.requestId,
          index: message.index,
          samples: samples.subarray(
            Math.round(part.from * RATE),
            Math.round(part.to * RATE)
          ),
          sampleRate: RATE,
          words: part.words.map((word) => ({
            start: word.start - part.start,
            end: word.end - part.start,
            from: word.from - part.from,
            to: word.to - part.from,
          })),
        })
      }
    }
  }

  return { post: (message) => void answer(message), end: () => undefined }
}
