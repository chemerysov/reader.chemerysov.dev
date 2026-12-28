import { type Device, findVoice, modelOf, voiceFor } from "./catalog"
import { chunksOf } from "./chunks"
import { createStyleTts } from "./engines/styletts"
import { createSupertonic } from "./engines/supertonic"
import {
  type Engine,
  load,
  loadRuntime,
  releaseAll,
  type Runtime,
} from "./engines/engine"
import {
  adoptOldCopies,
  areKept,
  DownloadError,
  filesOf,
  type Setup,
} from "./files"
import { detectLanguage } from "./detect"
import type { Language } from "./languages"
import type { FromWorker, Preferences, ToWorker } from "./messages"
import type { Skips } from "./skips"

function post(message: FromWorker, transfer: Transferable[] = []) {
  self.postMessage(message, transfer)
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// Where the models run, settled by the first message.
let device: Promise<Device> | null = null
// Models that failed on the graphics card and run on the processor since.
const offCard = new Set<string>()

async function pickDevice(
  wanted: Device | "auto",
  handheld: boolean
): Promise<Device> {
  // Phones keep to the processor unless told otherwise: their browsers end a
  // page that takes hundreds of megabytes of graphics memory.
  if (wanted === "wasm" || (wanted === "auto" && handheld)) {
    return "wasm"
  }
  try {
    return (await navigator.gpu?.requestAdapter()) ? "webgpu" : "wasm"
  } catch {
    return "wasm"
  }
}

const languageOf = (text: string, preferences: Preferences): Language =>
  preferences.language === "auto" ? detectLanguage(text) : preferences.language

/** What speaks a text in a language, given the reader's choices. */
async function setupFor(
  preferences: Preferences,
  language: Language
): Promise<{ setup: Setup; native: boolean }> {
  const { ref, native } = voiceFor(preferences, language)
  const model = modelOf(ref.model)
  const voice = findVoice(ref)!.voice
  const on = await device!
  return {
    setup: {
      model: ref.model,
      voice: ref.voice,
      // Of the voice's languages, the one it is to speak.
      language: voice.languages.includes(language)
        ? language
        : voice.languages[0]!,
      device: model.webgpu && !offCard.has(model.id) ? on : "wasm",
    },
    native,
  }
}

const keyOf = (setup: Setup) =>
  `${setup.model}/${setup.voice}/${setup.language}/${setup.device}`

let current: { key: string; engine: Engine } | null = null
let loading: { key: string; stop: AbortController } | null = null

async function megabytesMissing(setup: Setup): Promise<number> {
  const files = filesOf(setup)
  const kept = await Promise.all(files.map((file) => areKept([file])))
  return Math.round(
    files.reduce((sum, file, i) => sum + (kept[i] ? 0 : file.megabytes), 0)
  )
}

async function build(
  ort: Runtime,
  setup: Setup,
  signal: AbortSignal
): Promise<Engine> {
  let reported = -1
  const loaded = await load(ort, setup, signal, (done) => {
    // A hundred messages for a download, not one for every piece of it.
    const percent = Math.floor(done * 100)
    if (percent !== reported) {
      reported = percent
      post({
        type: "status",
        status: "loading",
        setup,
        megabytes: 0,
        progress: done,
        message: null,
      })
    }
  })
  const engine =
    setup.model === "supertonic"
      ? createSupertonic(ort, loaded)
      : createStyleTts(ort, setup, loaded)
  // The first run prepares the model for the device, and shows that it
  // works there.
  await engine.speak("Ready.", "en")
  return engine
}

/**
 * Makes a setup the one that speaks. Without `download`, a setup whose files
 * are not all in this browser is only reported, not fetched.
 */
async function prepare(
  setup: Setup,
  download: boolean
): Promise<Engine | null> {
  const key = keyOf(setup)
  if (current?.key === key) {
    return current.engine
  }
  const status = {
    type: "status",
    setup,
    progress: null,
    message: null,
  } as const
  if (!download && !(await areKept(filesOf(setup)))) {
    post({
      ...status,
      status: "idle",
      megabytes: await megabytesMissing(setup),
    })
    return null
  }
  const stop = new AbortController()
  loading = { key, stop }
  post({ ...status, status: "loading", megabytes: 0 })
  try {
    const ort = await loadRuntime(setup.device)
    current = null
    const engine = await build(ort, setup, stop.signal)
    current = { key, engine }
    post({ ...status, status: "ready", megabytes: 0 })
    return engine
  } catch (error) {
    if (stop.signal.aborted) {
      return null
    }
    await releaseAll()
    if (setup.device === "webgpu" && !(error instanceof DownloadError)) {
      // Not every graphics card runs every model; the processor does.
      console.warn(error)
      offCard.add(setup.model)
      return await prepare({ ...setup, device: "wasm" }, download)
    }
    post({
      ...status,
      status: "error",
      megabytes: 0,
      message: describe(error),
    })
    return null
  } finally {
    if (loading?.stop === stop) {
      loading = null
    }
  }
}

// One thing at a time: ONNX Runtime refuses a second run of a session while
// one is going, and a model must not be let go while it speaks.
let queue: Promise<unknown> = Promise.resolve()

function enqueue(task: () => Promise<void>) {
  queue = queue.then(task).catch((error: unknown) => {
    console.error(error)
  })
}

/** Ends a download that what was just asked for no longer wants. */
function supersede(setup: Setup) {
  if (loading !== null && loading.key !== keyOf(setup)) {
    loading.stop.abort()
  }
}

// The reading whose chunks are being spoken, what speaks them, and the
// language its first part was taken to be in.
let reading: {
  requestId: number
  engine: Engine
  language: Language
  native: boolean
  skips: Skips
} | null = null

async function handle(message: ToWorker) {
  switch (message.type) {
    case "start":
      device = pickDevice(message.device, message.handheld)
      // Before anything looks for a voice in this browser.
      enqueue(adoptOldCopies)
      return
    case "detect":
      post({
        type: "detected",
        id: message.id,
        language: detectLanguage(message.text),
      })
      return
    case "use": {
      const { setup } = await setupFor(
        message.preferences,
        message.preferences.language === "auto"
          ? "en"
          : message.preferences.language
      )
      supersede(setup)
      enqueue(async () => {
        await prepare(setup, message.download)
      })
      return
    }
    case "read": {
      const { requestId, part, text, counted, from, to, preferences } = message
      if (part > 0) {
        // In its turn, after the part before it.
        enqueue(() => {
          if (reading?.requestId === requestId) {
            post({
              type: "chunks",
              requestId,
              part,
              chunks: chunksOf(text, reading.language, from, to, reading.skips),
              language: reading.language,
              native: reading.native,
            })
          }
          return Promise.resolve()
        })
        return
      }
      const language = languageOf(text, preferences)
      const { skips } = preferences
      const { setup, native } = await setupFor(preferences, language)
      supersede(setup)
      enqueue(async () => {
        const engine = await prepare(setup, true)
        if (engine === null) {
          return
        }
        reading = { requestId, engine, language, native, skips }
        post({
          type: "chunks",
          requestId,
          part,
          // Cut where the reading begins, which may be within a sentence.
          chunks: [
            ...chunksOf(text, language, counted, from, skips),
            ...chunksOf(text, language, from, to, skips),
          ],
          language,
          native,
        })
      })
      return
    }
    case "generate": {
      const { requestId, index, text, language, runsOn } = message
      enqueue(async () => {
        if (reading?.requestId !== requestId) {
          return
        }
        try {
          const { samples, sampleRate, words } = await reading.engine.speak(
            text,
            language,
            runsOn
          )
          post(
            { type: "audio", requestId, index, samples, sampleRate, words },
            [samples.buffer]
          )
        } catch (error) {
          post({ type: "failed", requestId, index, message: describe(error) })
        }
      })
      return
    }
  }
}

// ONNX Runtime starts its threads from this file too, named em-pthread. They
// run only its code.
if (!self.name.startsWith("em-pthread")) {
  self.addEventListener("message", (event: MessageEvent<ToWorker>) => {
    void handle(event.data)
  })
}
