// The files each model is made of, on Hugging Face, and the copy of them kept
// in this browser. Each is named at a fixed revision, so that what a visitor
// downloads is what Reader was tested with.

import type { Device, ModelId } from "./catalog"
import type { Language } from "./languages"

export type ModelFile = {
  url: string
  /** Megabytes, for the progress of a download. */
  megabytes: number
}

const hub = (repository: string, revision: string, path: string) =>
  `https://huggingface.co/${repository}/resolve/${revision}/${path}`

const KOKORO = "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped"
const KOKORO_VOICES = "onnx-community/Kokoro-82M-v1.0-ONNX"

const KOKORO_REVISION = "dd4401a9add81ac692d20e240d22ec9dda82cc29"
const KOKORO_VOICES_REVISION = "1939ad2a8e416c0acfeecc08a694d14ef25f2231"
// The model for the graphics card, and the smaller one for the processor.
const KOKORO_MODELS = {
  webgpu: { path: "onnx/model.onnx", megabytes: 325.5 },
  wasm: { path: "onnx/model_quantized.onnx", megabytes: 92.4 },
} as const

const kokoroVoice = (voice: string) =>
  hub(KOKORO_VOICES, KOKORO_VOICES_REVISION, `voices/${voice}.bin`)

function kokoro(device: Device, voice: string): ModelFile[] {
  const { path, megabytes } = KOKORO_MODELS[device]
  return [
    { url: hub(KOKORO, KOKORO_REVISION, path), megabytes },
    { url: kokoroVoice(voice), megabytes: 0.5 },
  ]
}

// Megabytes of Kitten's voice packs, one a language; the others are 2.1.
const VOICE_PACKS: Record<
  "nano" | "mini",
  Partial<Record<Language, number>>
> = {
  nano: { en: 5.2, fr: 1.6 },
  mini: {
    en: 5.7,
    de: 6.8,
    es: 6.8,
    it: 6.8,
    pt: 6.8,
    ru: 6.8,
    fr: 4.2,
    fi: 2.6,
    nl: 2.6,
    da: 1.6,
    ko: 1.6,
    sv: 1.6,
    tr: 1,
  },
}

function kitten(size: "nano" | "mini", language: Language): ModelFile[] {
  const repository = `KittenML/kitten-tts-2-${size}`
  const revision =
    size === "nano"
      ? "0843ae614780b04e4260c91b601e374c4b81250d"
      : "8e89ae2a718ee4bb893c67d67657e520e6112faf"
  return [
    {
      url: hub(
        repository,
        revision,
        size === "nano"
          ? `kitten_tts_2_nano_${language}.onnx`
          : "kitten_tts_2_mini.onnx"
      ),
      megabytes: size === "nano" ? 17.4 : 82.7,
    },
    {
      url: hub(repository, revision, `voices_${language}.npz`),
      megabytes: VOICE_PACKS[size][language] ?? 2.1,
    },
  ]
}

const supertonicFile = (path: string, megabytes: number): ModelFile => ({
  url: hub(
    "Supertone/supertonic-3",
    "3cadd1ee6394adea1bd021217a0e650ede09a323",
    path
  ),
  megabytes,
})

const supertonic = (voice: string): ModelFile[] => [
  supertonicFile("onnx/duration_predictor.onnx", 3.7),
  supertonicFile("onnx/text_encoder.onnx", 36.4),
  supertonicFile("onnx/vector_estimator.onnx", 256.5),
  supertonicFile("onnx/vocoder.onnx", 101.4),
  supertonicFile("onnx/tts.json", 0.01),
  supertonicFile("onnx/unicode_indexer.json", 0.3),
  supertonicFile(`voice_styles/${voice}.json`, 0.3),
]

/** What is loaded to speak: a voice of a model, in a language, on a device. */
export type Setup = {
  model: ModelId
  voice: string
  language: Language
  device: Device
}

const FILES: Record<ModelId, (setup: Setup) => ModelFile[]> = {
  kokoro: ({ device, voice }) => kokoro(device, voice),
  "kitten-nano": ({ language }) => kitten("nano", language),
  "kitten-mini": ({ language }) => kitten("mini", language),
  supertonic: ({ voice }) => supertonic(voice),
}

/** The files a setup needs, the model's first and its voice's last. */
export const filesOf = (setup: Setup): ModelFile[] => FILES[setup.model](setup)

/** Megabytes a setup downloads when none of its files are in the browser. */
export const megabytesOf = (setup: Setup): number =>
  Math.round(filesOf(setup).reduce((sum, file) => sum + file.megabytes, 0))

export const CACHE = "reader-models"

/** The copy of a file kept in this browser, if there is one. */
async function kept(file: ModelFile): Promise<Response | undefined> {
  return (await caches.open(CACHE)).match(file.url)
}

// Where the libraries of Reader's first versions kept Kokoro, under the
// addresses they fetched it from.
const OLD_MODELS = "transformers-cache"
const OLD_VOICES = "kokoro-voices"

/**
 * Moves what Reader's first versions kept of Kokoro to where files are kept
 * now, so that it is not downloaded again, and removes the rest of what they
 * left in this browser.
 */
export async function adoptOldCopies() {
  try {
    const cache = await caches.open(CACHE)
    if (await caches.has(OLD_MODELS)) {
      const old = await caches.open(OLD_MODELS)
      for (const request of await old.keys()) {
        const model = Object.values(KOKORO_MODELS).find(({ path }) =>
          request.url.endsWith(`/${KOKORO}/resolve/main/${path}`)
        )
        // oxlint-disable-next-line no-await-in-loop -- A handful of files.
        const copy = await old.match(request)
        if (model !== undefined && copy !== undefined) {
          // oxlint-disable-next-line no-await-in-loop
          await cache.put(hub(KOKORO, KOKORO_REVISION, model.path), copy)
        }
      }
      await caches.delete(OLD_MODELS)
    }
    if (await caches.has(OLD_VOICES)) {
      const old = await caches.open(OLD_VOICES)
      for (const request of await old.keys()) {
        const voice = /\/voices\/(\w+)\.bin$/.exec(request.url)?.[1]
        // oxlint-disable-next-line no-await-in-loop -- A voice or two.
        const copy = await old.match(request)
        if (voice !== undefined && copy !== undefined) {
          // oxlint-disable-next-line no-await-in-loop
          await cache.put(kokoroVoice(voice), copy)
        }
      }
      await caches.delete(OLD_VOICES)
    }
  } catch {
    // Without a cache there is nothing to move.
  }
}

/** Whether every file is already in this browser. */
export async function areKept(files: readonly ModelFile[]): Promise<boolean> {
  try {
    const found = await Promise.all(files.map(kept))
    return found.every((each) => each !== undefined)
  } catch {
    // The browser keeps no cache, as some private windows do not.
    return false
  }
}

/** A file could not be fetched: the connection's fault, not the model's. */
export class DownloadError extends Error {}

/**
 * Fetches a file, keeping a copy in the cache as it arrives. The copy is
 * fed from the download itself: WebKit refuses to keep one made afterwards
 * from the whole file.
 */
async function download(
  file: ModelFile,
  cache: Cache | null,
  signal: AbortSignal,
  onBytes: (bytes: number) => void
): Promise<ArrayBuffer> {
  try {
    const response = await fetch(file.url, { signal })
    if (!response.ok || response.body === null) {
      throw new Error(String(response.status))
    }
    const [copy, body] = response.body.tee()
    // A full disk loses the copy, not the reading.
    const keeping = cache
      ?.put(file.url, new Response(copy, { headers: response.headers }))
      .catch(() => undefined)
    // Gathered into one stretch of memory, which grows when the server did
    // not say how much is coming. (WebKit fails to read back a Blob made of
    // as many pieces as a model arrives in.)
    let bytes = new Uint8Array(
      Number(response.headers.get("content-length")) || 1 << 20
    )
    let length = 0
    const reader = body.getReader()
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- A stream is read in order.
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      if (length + value.length > bytes.length) {
        const grown = new Uint8Array(
          Math.max(bytes.length * 2, length + value.length)
        )
        grown.set(bytes.subarray(0, length))
        bytes = grown
      }
      bytes.set(value, length)
      length += value.length
      onBytes(value.length)
    }
    await keeping
    return length === bytes.length
      ? bytes.buffer
      : bytes.buffer.slice(0, length)
  } catch (error) {
    // A copy cut short is no copy.
    await cache?.delete(file.url).catch(() => undefined)
    signal.throwIfAborted()
    throw new DownloadError(
      "The voice could not be downloaded. Check the connection and try again.",
      { cause: error }
    )
  }
}

/**
 * The contents of the files, from this browser's copy or else downloaded and
 * kept. `onProgress` is told how much of a download is done, from 0 to 1.
 */
export async function loadFiles(
  files: readonly ModelFile[],
  signal: AbortSignal,
  onProgress: (done: number) => void
): Promise<ArrayBuffer[]> {
  let cache: Cache | null = null
  try {
    cache = await caches.open(CACHE)
  } catch {
    // Without a cache the files are downloaded on every visit.
  }
  const found = await Promise.all(
    files.map(async (file) => (cache === null ? undefined : kept(file)))
  )
  const total = files.reduce(
    (sum, file, i) => sum + (found[i] === undefined ? file.megabytes : 0),
    0
  )
  let done = 0
  return Promise.all(
    files.map(async (file, i) => {
      const copy = found[i]
      if (copy !== undefined) {
        return copy.arrayBuffer()
      }
      return download(file, cache, signal, (bytes) => {
        done += bytes / 1e6
        onProgress(Math.min(1, done / total))
      })
    })
  )
}

// Which model a kept file belongs to, by the repository in its address.
const OWNERS: [part: string, model: ModelId][] = [
  ["/Kokoro-82M-", "kokoro"],
  ["/kitten-tts-2-nano/", "kitten-nano"],
  ["/kitten-tts-2-mini/", "kitten-mini"],
  ["/supertonic-3/", "supertonic"],
]
/**
 * How many megabytes of each model this browser keeps. A browser without a
 * cache keeps none, and a page that is closing stops the count where it is.
 */
export async function keptModels(): Promise<Map<ModelId, number>> {
  const sizes = new Map<ModelId, number>()
  try {
    const cache = await caches.open(CACHE)
    for (const request of await cache.keys()) {
      const model = OWNERS.find(([part]) => request.url.includes(part))?.[1]
      // oxlint-disable-next-line no-await-in-loop -- A dozen files at most.
      const blob = await (await cache.match(request))?.blob()
      if (model !== undefined && blob !== undefined) {
        sizes.set(model, (sizes.get(model) ?? 0) + blob.size / 1e6)
      }
    }
  } catch {
    // What was counted stands.
  }
  return sizes
}

/** Removes a model's files from this browser, or every model's. */
export async function forgetModels(model?: ModelId) {
  const cache = await caches.open(CACHE)
  for (const request of await cache.keys()) {
    const owner = OWNERS.find(([part]) => request.url.includes(part))?.[1]
    if (model === undefined || owner === model) {
      // oxlint-disable-next-line no-await-in-loop -- A dozen files at most.
      await cache.delete(request)
    }
  }
}
