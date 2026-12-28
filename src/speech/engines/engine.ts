// What every speech model gives the worker, and the ONNX Runtime sessions
// they run in.

import type { InferenceSession, Tensor } from "onnxruntime-web"

import type { Device } from "../catalog"
import { filesOf, loadFiles, type Setup } from "../files"
import type { Language } from "../languages"
import type { WordTiming } from "../timing"

export type Synthesis = {
  samples: Float32Array<ArrayBuffer>
  sampleRate: number
  /** When each word of the text is spoken. */
  words: WordTiming[]
}

export type Engine = {
  /**
   * Speaks a piece of text in the language it is in; `runsOn` says that its
   * sentence goes on in the next piece.
   */
  speak: (
    text: string,
    language: Language,
    runsOn?: boolean
  ) => Promise<Synthesis>
}

export type Runtime = typeof import("onnxruntime-web")

const runtimes = new Map<Device, Promise<Runtime>>()

/**
 * ONNX Runtime, in the build for the device: the one that also runs on the
 * graphics card is twice the size, and lacks operations Kitten TTS needs on
 * the processor.
 */
export function loadRuntime(device: Device): Promise<Runtime> {
  let runtime = runtimes.get(device)
  if (runtime === undefined) {
    runtime = (
      device === "webgpu"
        ? import("onnxruntime-web/webgpu")
        : import("onnxruntime-web/wasm")
    ).then((ort) => {
      ort.env.logLevel = "error"
      return ort
    })
    runtimes.set(device, runtime)
  }
  return runtime
}

// The sessions in memory, by the address of their model file. A change of
// voice within a model keeps its session; a change of model lets it go.
const sessions = new Map<string, InferenceSession>()

/** What a setup's files hold, once they are in this browser. */
export type Loaded = {
  session: (index: number) => InferenceSession
  data: (index: number) => ArrayBuffer
}

/**
 * Gets a setup's files, downloading those this browser lacks, and starts a
 * session for each model among them, on the setup's device.
 */
export async function load(
  ort: Runtime,
  setup: Setup,
  signal: AbortSignal,
  onProgress: (done: number) => void
): Promise<Loaded> {
  const files = filesOf(setup)
  const wanted = files.filter((file) => !sessions.has(file.url))
  const buffers = await loadFiles(wanted, signal, onProgress)
  const data = new Map(wanted.map((file, i) => [file.url, buffers[i]!]))
  // Let go of the model before this one first, so that two never share the
  // memory of a phone.
  const urls = new Set(files.map((file) => file.url))
  await Promise.all(
    [...sessions].map(async ([url, session]) => {
      if (!urls.has(url)) {
        sessions.delete(url)
        await session.release()
      }
    })
  )
  for (const file of wanted) {
    if (file.url.endsWith(".onnx")) {
      signal.throwIfAborted()
      sessions.set(
        file.url,
        // One at a time: the runtime compiles a model on all its threads.
        // oxlint-disable-next-line no-await-in-loop
        await ort.InferenceSession.create(new Uint8Array(data.get(file.url)!), {
          executionProviders: [setup.device],
          // Errors only: its warnings say where each operation runs.
          logSeverityLevel: 3,
        })
      )
      data.delete(file.url)
    }
  }
  return {
    session: (index) => sessions.get(files[index]!.url)!,
    data: (index) => data.get(files[index]!.url)!,
  }
}

/** Releases every session, as when a setup failed half loaded. */
export async function releaseAll() {
  const held = [...sessions.values()]
  sessions.clear()
  await Promise.all(
    held.map((session) => session.release().catch(() => undefined))
  )
}

/** A tensor's values, read back from the graphics card when they are there. */
export async function read(tensor: Tensor): Promise<Tensor["data"]> {
  const values = await tensor.getData()
  tensor.dispose()
  return values
}

/** A tensor's values as the 32-bit floats the models give audio in. */
export async function floats(tensor: Tensor): Promise<Float32Array> {
  const values = await read(tensor)
  if (!(values instanceof Float32Array)) {
    throw new TypeError("The model returned no audio.")
  }
  return values
}

/** The samples of several pieces of audio, one after another. */
export function join(parts: Float32Array[]): Float32Array<ArrayBuffer> {
  const joined = new Float32Array(
    parts.reduce((sum, part) => sum + part.length, 0)
  )
  let at = 0
  for (const part of parts) {
    joined.set(part, at)
    at += part.length
  }
  return joined
}

// Five thousandths of a second, over which a cut end of audio is faded so
// that it does not click.
const FADE_SECONDS = 0.005

export function fade(samples: Float32Array, sampleRate: number) {
  const length = Math.min(
    Math.round(sampleRate * FADE_SECONDS),
    samples.length >> 3
  )
  for (let i = 0; i < length; i++) {
    const gain = i / length
    samples[i]! *= gain
    samples[samples.length - 1 - i]! *= gain
  }
}
