// Records the landing page read aloud by Kokoro's voice Heart, with Reader's
// own engine in a browser, as the app would read it: `public/narration/
// landing.mp3`, and `src/site/narration.json` with when each sentence and
// word is spoken. Run it after the landing page's text changes, then build:
// the build stops when the two disagree. DUMP=<file> also writes the audio as
// a WAV file, for a speech recogniser.
//   node tools/narrate.mjs
/* oxlint-disable unicorn/require-post-message-target-origin -- The messages go to a worker, which takes no origin. */
import { execFileSync } from "node:child_process"
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"

import { pauseBetween } from "../src/speech/pauses.ts"
import { open, wav } from "../test/voices.mjs"
import { narrated } from "./narration.ts"
import { serve } from "./serve.mjs"

const RATE = 24_000
// Silence before the first word and after the last, in seconds.
const LEAD = 0.1
const TAIL = 0.3
// As loud as a sample is to count as sound, as in `src/site/recording.ts`.
const SOUND = 0.02
const AUDIO = "public/narration/landing.mp3"
const TIMES = "src/site/narration.json"

// The page and the engine as they now stand; the build's own check of the
// recording is off, since it is about to be made.
execFileSync("pnpm", ["exec", "vite", "build"], {
  env: { ...process.env, READER_NARRATING: "1" },
  stdio: "inherit",
})
const pieces = narrated(await readFile("dist/index.html", "utf8"))
const text = pieces.join("\n\n")
const script = (await readdir("dist/assets")).find((name) =>
  /^worker-.*\.js$/.test(name)
)

const own = await serve()
// The graphics card runs Kokoro at full precision, where the processor is
// given a smaller model.
const { context, page } = await open({ device: "webgpu" })
await page.goto(`${own.url}/app/`, { waitUntil: "load" })
const spoken = await page.evaluate(
  ({ url, read }) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(url, { type: "module" })
      const audio = []
      let chunks = []
      let setup = null
      const ask = (index) =>
        worker.postMessage({
          type: "generate",
          requestId: 1,
          index,
          text: chunks[index].text,
          language: chunks[index].language,
          runsOn: chunks[index].runsOn,
        })
      worker.addEventListener("message", ({ data }) => {
        if (data.type === "status") {
          setup = data.setup
          if (data.status === "error") {
            reject(new Error(data.message))
          }
        } else if (data.type === "chunks") {
          chunks = data.chunks
          ask(0)
        } else if (data.type === "audio") {
          // As 16-bit samples in base64, which crosses to Node quickly.
          const pcm = Int16Array.from(data.samples, (sample) =>
            Math.round(Math.max(-1, Math.min(1, sample)) * 32767)
          )
          let binary = ""
          const bytes = new Uint8Array(pcm.buffer)
          for (let i = 0; i < bytes.length; i += 0x8000) {
            binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
          }
          audio[data.index] = {
            pcm: btoa(binary),
            sampleRate: data.sampleRate,
            words: data.words,
          }
          if (data.index + 1 < chunks.length) {
            ask(data.index + 1)
          } else {
            resolve({ chunks, audio, setup })
          }
        } else if (data.type === "failed") {
          reject(new Error(data.message))
        }
      })
      worker.postMessage({ type: "start", device: "webgpu", handheld: false })
      worker.postMessage({
        type: "read",
        requestId: 1,
        part: 0,
        text: read,
        counted: 0,
        from: 0,
        to: read.length,
        preferences: {
          voice: { model: "kokoro", voice: "af_heart" },
          byLanguage: {},
          language: "en",
        },
      })
    }),
  { url: `/assets/${script}`, read: text }
)
await context.close()
own.close()

const { chunks, audio, setup } = spoken
if (setup?.device !== "webgpu" || setup.voice !== "af_heart") {
  throw new Error(
    `Recorded with ${JSON.stringify(setup)}, not Heart on the graphics card.`
  )
}

// Where each piece starts in the text read.
const starts = []
let at = 0
for (const piece of pieces) {
  starts.push(at)
  at += piece.length + 2
}
const round = (seconds) => Math.round(seconds * 1000) / 1000

const samples = []
const silence = (seconds) =>
  samples.push(...Array.from({ length: Math.round(seconds * RATE) }, () => 0))
const sentences = []
silence(LEAD)
chunks.forEach((chunk, i) => {
  const { pcm, sampleRate, words } = audio[i]
  if (sampleRate !== RATE) {
    throw new Error(`Audio at ${sampleRate} Hz.`)
  }
  if (i > 0) {
    silence(pauseBetween(text, chunks[i - 1], chunk))
  }
  const from = samples.length / RATE
  const bytes = Buffer.from(pcm, "base64")
  for (let j = 0; j < bytes.length; j += 2) {
    samples.push(bytes.readInt16LE(j) / 32767)
  }
  const piece = starts.findLastIndex((start) => start <= chunk.start)
  const start = chunk.start - starts[piece]
  sentences.push({
    piece,
    start,
    end: start + chunk.text.length,
    from: round(from),
    to: round(samples.length / RATE),
    words: words.map((word) => [
      start + word.start,
      start + word.end,
      round(from + word.from),
      round(from + word.to),
    ]),
  })
})
silence(TAIL)

const scratch = "node_modules/.cache/reader-narration"
await mkdir(scratch, { recursive: true })
await mkdir("public/narration", { recursive: true })
const file = process.env.DUMP ?? `${scratch}/landing.wav`
await writeFile(file, wav(samples, RATE))
// Marked as generated by AI in the file itself, as the EU's AI Act asks of
// synthetic audio that is handed out.
execFileSync("ffmpeg", [
  "-y",
  "-loglevel",
  "error",
  "-i",
  file,
  "-ac",
  "1",
  "-c:a",
  "libmp3lame",
  "-b:a",
  "48k",
  "-metadata",
  "title=Reader, the front page read aloud",
  "-metadata",
  "artist=Kokoro, voice Heart (AI-generated)",
  "-metadata",
  "comment=Synthetic speech, generated by AI: the model Kokoro-82M, voice af_heart.",
  AUDIO,
])
await writeFile(
  TIMES,
  JSON.stringify({
    pieces,
    seconds: round(samples.length / RATE),
    // When its first sound is, which places it in what a browser decodes.
    sound: round(samples.findIndex((each) => Math.abs(each) >= SOUND) / RATE),
    sentences,
  })
)
execFileSync("pnpm", ["exec", "prettier", "--write", TIMES], {
  stdio: "ignore",
})
console.log(
  `${chunks.length} sentences, ${(samples.length / RATE).toFixed(1)} s, on ${setup.device}: ${AUDIO}, ${TIMES}. Build again.`
)
