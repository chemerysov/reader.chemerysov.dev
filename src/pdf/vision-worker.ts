// Runs the models that read the pages of a PDF, off the page's own thread:
// the layout model, and the two of text recognition. Each is fetched when a
// page first needs it.

import type { InferenceSession } from "onnxruntime-web"

import { sorted } from "@/lib/sorted"
import type { Device } from "@/speech/catalog"
import { loadRuntime, read } from "@/speech/engines/engine"
import { DownloadError, loadFiles, type ModelFile } from "@/speech/files"

import { DETECTION, LAYOUT, RECOGNITION, type Script } from "./models"
import {
  cutOut,
  cutWidth,
  lettersOf,
  LINE_HEIGHT,
  linesIn,
  type ReadLine,
  readLine,
  type TextLine,
} from "./ocr"
import { LAYOUT_SIDE, regionsOf } from "./regions"
import type { Region, Word } from "./types"
import type { FromVision, ToVision } from "./vision-messages"

function post(message: FromVision) {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- A worker's postMessage has no target origin.
  self.postMessage(message)
}

const never = new AbortController().signal

/** The files' contents, fetched if this browser lacks them. */
async function fetched(files: readonly ModelFile[]): Promise<ArrayBuffer[]> {
  let reported = -1
  post({ type: "loading", progress: null })
  try {
    return await loadFiles(files, never, (done) => {
      const percent = Math.floor(done * 100)
      if (percent !== reported) {
        reported = percent
        post({ type: "loading", progress: done })
      }
    })
  } finally {
    post({ type: "loaded" })
  }
}

async function start(
  model: ArrayBuffer,
  device: Device = "wasm"
): Promise<InferenceSession> {
  const ort = await loadRuntime(device)
  return ort.InferenceSession.create(new Uint8Array(model), {
    executionProviders: [device],
    logSeverityLevel: 3,
  })
}

/** Something made once for each key, and again if making it failed. */
function once<K, T>(make: (key: K) => Promise<T>): (key: K) => Promise<T> {
  const made = new Map<K, Promise<T>>()
  return (key) => {
    let promise = made.get(key)
    if (promise === undefined) {
      promise = make(key).catch((error: unknown) => {
        made.delete(key)
        throw error
      })
      made.set(key, promise)
    }
    return promise
  }
}

// The layout model runs on the processor: ONNX Runtime's builds for the
// graphics card lack operations it needs.
const layout = once(async (device: "wasm") =>
  start((await fetched([LAYOUT]))[0]!, device)
)
const detection = once(async (device: Device) =>
  start((await fetched([DETECTION]))[0]!, device)
)
const readerOf = (script: Script) =>
  once(async (device: Device) => {
    const [model, settings] = await fetched(RECOGNITION[script])
    return {
      session: await start(model!, device),
      letters: lettersOf(new TextDecoder().decode(settings)),
    }
  })
const readers = { latin: readerOf("latin"), cyrillic: readerOf("cyrillic") }

// Where text is recognised: on the graphics card where a computer has one,
// which is several times faster. A phone keeps to its processor, as it does
// for the voices.
let recognitionDevice: Promise<Device> | null = null

function deviceFor(handheld: boolean): Promise<Device> {
  recognitionDevice ??= (async (): Promise<Device> => {
    if (handheld) {
      return "wasm"
    }
    try {
      return (await navigator.gpu?.requestAdapter()) ? "webgpu" : "wasm"
    } catch {
      return "wasm"
    }
  })()
  return recognitionDevice
}

function pixelsOf(picture: ImageBitmap, width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (context === null) {
    throw new Error("This browser cannot read a picture's pixels.")
  }
  context.drawImage(picture, 0, 0, width, height)
  return context.getImageData(0, 0, width, height).data
}

async function regionsIn(picture: ImageBitmap): Promise<Region[]> {
  const session = await layout("wasm")
  const ort = await loadRuntime("wasm")
  const side = LAYOUT_SIDE
  const pixels = pixelsOf(picture, side, side)
  const plane = side * side
  const image = new Float32Array(3 * plane)
  for (let i = 0; i < plane; i++) {
    image[i] = pixels[i * 4]! / 255
    image[plane + i] = pixels[i * 4 + 1]! / 255
    image[2 * plane + i] = pixels[i * 4 + 2]! / 255
  }
  const feeds: Record<string, InstanceType<typeof ort.Tensor>> = {
    image: new ort.Tensor("float32", image, [1, 3, side, side]),
    im_shape: new ort.Tensor("float32", new Float32Array([side, side]), [1, 2]),
    scale_factor: new ort.Tensor("float32", new Float32Array([1, 1]), [1, 2]),
  }
  const result = await session.run(feeds)
  // In the order the model gives them: the regions, how many, which query
  // each is of, then what comes before what and what follows what.
  const [boxes, , queries, before, next] = await Promise.all(
    session.outputNames.map((name) => read(result[name]!))
  )
  if (
    !(boxes instanceof Float32Array) ||
    !(queries instanceof BigInt64Array || queries instanceof Int32Array) ||
    !(before instanceof Float32Array) ||
    !(next instanceof Float32Array)
  ) {
    throw new TypeError("The layout model answered in a form not known.")
  }
  return regionsOf({ boxes, queries, before, next })
}

// The detection model looks at a page no longer than this on its longer
// side, in pixels that are multiples of 32.
const DETECTION_SIDE = 1280

async function linesOf(
  picture: ImageBitmap,
  device: Device
): Promise<TextLine[]> {
  const session = await detection(device)
  const ort = await loadRuntime(device)
  const scale = DETECTION_SIDE / Math.max(picture.width, picture.height)
  const width = Math.max(32, Math.round((picture.width * scale) / 32) * 32)
  const height = Math.max(32, Math.round((picture.height * scale) / 32) * 32)
  const pixels = pixelsOf(picture, width, height)
  const plane = width * height
  const image = new Float32Array(3 * plane)
  // Blue first, as the model was trained, each plane with the mean and
  // spread its settings give in that order.
  const mean = [0.485, 0.456, 0.406]
  const spread = [0.229, 0.224, 0.225]
  for (let i = 0; i < plane; i++) {
    for (let channel = 0; channel < 3; channel++) {
      image[channel * plane + i] =
        (pixels[i * 4 + 2 - channel]! / 255 - mean[channel]!) / spread[channel]!
    }
  }
  const result = await session.run({
    [session.inputNames[0]!]: new ort.Tensor("float32", image, [
      1,
      3,
      height,
      width,
    ]),
  })
  const map = await read(result[session.outputNames[0]!]!)
  if (!(map instanceof Float32Array)) {
    throw new TypeError("The detection model answered in a form not known.")
  }
  // Back in the picture's own pixels.
  const sx = picture.width / width
  const sy = picture.height / height
  return linesIn(map, width, height).map((line) => ({
    cx: line.cx * sx,
    cy: line.cy * sy,
    width: line.width * sx,
    height: line.height * sy,
    angle: line.angle,
  }))
}

// Lines are read a few at a time, those of a like length together, so that
// none is padded out far.
const BATCH_LINES = 8
const BATCH_PIXELS = 4800

async function readLines(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  lines: readonly TextLine[],
  script: Script,
  device: Device
): Promise<ReadLine[]> {
  const { session, letters } = await readers[script](device)
  const ort = await loadRuntime(device)
  const texts: ReadLine[] = lines.map(() => ({ words: [], sure: 0 }))
  const order = sorted(
    lines.map((line, index) => ({ index, cut: cutWidth(line) })),
    (a, b) => a.cut - b.cut
  )
  for (let from = 0; from < order.length;) {
    let to = from + 1
    while (
      to < order.length &&
      to - from < BATCH_LINES &&
      order[to]!.cut * (to - from + 1) <= BATCH_PIXELS
    ) {
      to++
    }
    const batch = order.slice(from, to)
    const rowWidth = Math.ceil(batch.at(-1)!.cut / 8) * 8
    const input = new Float32Array(batch.length * 3 * LINE_HEIGHT * rowWidth)
    batch.forEach(({ index }, row) =>
      cutOut(pixels, width, height, lines[index]!, input, row, rowWidth)
    )
    // oxlint-disable-next-line no-await-in-loop -- One run of a session at a time.
    const result = await session.run({
      [session.inputNames[0]!]: new ort.Tensor("float32", input, [
        batch.length,
        3,
        LINE_HEIGHT,
        rowWidth,
      ]),
    })
    const tensor = result[session.outputNames[0]!]!
    const [, steps = 0, classes = 0] = tensor.dims
    // oxlint-disable-next-line no-await-in-loop
    const answer = await read(tensor)
    if (!(answer instanceof Float32Array) || classes !== letters.length + 2) {
      throw new TypeError("The recognition model answered in a form not known.")
    }
    batch.forEach(({ index, cut }, row) => {
      texts[index] = readLine(
        answer,
        row,
        steps,
        classes,
        letters,
        cut / rowWidth
      )
    })
    from = to
  }
  return texts
}

const sureness = (lines: readonly ReadLine[]) =>
  lines.length === 0
    ? 0
    : lines.reduce((sum, line) => sum + line.sure, 0) / lines.length

// The writing the last page was in, which the next is tried in first.
let script: Script = "latin"
// A page read less surely than this is tried in the other writing.
const UNSURE = 0.85
// A line read less surely than this is not text.
const NOT_TEXT = 0.5

async function wordsOn(picture: ImageBitmap, device: Device): Promise<Word[]> {
  const lines = await linesOf(picture, device)
  if (lines.length === 0) {
    return []
  }
  const { width, height } = picture
  const pixels = pixelsOf(picture, width, height)
  let texts = await readLines(pixels, width, height, lines, script, device)
  if (sureness(texts) < UNSURE) {
    // A few lines say whether the other writing reads better.
    const other: Script = script === "latin" ? "cyrillic" : "latin"
    const sample = sorted(
      lines.map((line, index) => ({ line, index })),
      (a, b) => b.line.width - a.line.width
    ).slice(0, 6)
    const tried = await readLines(
      pixels,
      width,
      height,
      sample.map(({ line }) => line),
      other,
      device
    )
    if (sureness(tried) > sureness(sample.map(({ index }) => texts[index]!))) {
      script = other
      texts = await readLines(pixels, width, height, lines, script, device)
    }
  }
  const words: Word[] = []
  lines.forEach((line, index) => {
    const { words: found, sure } = texts[index]!
    if (sure < NOT_TEXT) {
      return
    }
    const cos = Math.cos(line.angle)
    const sin = Math.sin(line.angle)
    for (const word of found) {
      // A lone word takes its line's whole box, which is surer than the
      // model's count of slices.
      const from = found.length === 1 ? 0 : word.from
      const to = found.length === 1 ? 1 : word.to
      const along = ((from + to) / 2 - 0.5) * line.width
      const long = Math.max((to - from) * line.width, line.height * 0.3)
      words.push({
        text: word.text,
        x: (line.cx + along * cos - long / 2) / width,
        y: (line.cy + along * sin - line.height / 2) / height,
        w: long / width,
        h: line.height / height,
        size: (line.height * 0.72) / height,
      })
    }
  })
  return words
}

async function wordsIn(
  picture: ImageBitmap,
  handheld: boolean
): Promise<Word[]> {
  const device = await deviceFor(handheld)
  try {
    return await wordsOn(picture, device)
  } catch (error) {
    if (device !== "webgpu" || error instanceof DownloadError) {
      throw error
    }
    // Not every graphics card runs every model; the processor does.
    console.warn(error)
    recognitionDevice = Promise.resolve("wasm")
    return wordsOn(picture, "wasm")
  }
}

// One page at a time: a session refuses a second run while one is going.
let queue: Promise<unknown> = Promise.resolve()

function handle(message: ToVision) {
  queue = queue.then(async () => {
    const { id, picture } = message
    try {
      if (message.type === "regions") {
        post({ type: "regions", id, regions: await regionsIn(picture) })
      } else {
        post({
          type: "words",
          id,
          words: await wordsIn(picture, message.handheld),
        })
      }
    } catch (error) {
      post({
        type: "failed",
        id,
        message: error instanceof Error ? error.message : String(error),
      })
    } finally {
      picture.close()
    }
  })
}

// ONNX Runtime starts its threads from this file too, named em-pthread. They
// run only its code.
if (!self.name.startsWith("em-pthread")) {
  self.addEventListener("message", (event: MessageEvent<ToVision>) => {
    handle(event.data)
  })
}
