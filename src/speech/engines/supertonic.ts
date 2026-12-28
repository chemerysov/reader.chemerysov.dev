// Supertonic 3: reads the text itself, in thirty-one languages, and makes the
// speech in a few passes from noise. After Supertone's own web example
// (MIT, github.com/supertone-inc/supertonic).

import type { Tensor } from "onnxruntime-web"

import { straightened } from "../apostrophes"
import { withoutDot } from "../dots"
import { languagesOf, modelOf } from "../catalog"
import type { Language } from "../languages"
import { alignWords } from "../timing"
import {
  type Engine,
  floats,
  type Loaded,
  read,
  type Runtime,
  type Synthesis,
} from "./engine"

// More passes are cleaner and slower; Supertone's examples use five.
const STEPS = 5

type Settings = {
  ae: { sample_rate: number; base_chunk_size: number }
  ttl: { chunk_compress_factor: number; latent_dim: number }
}

type Style = {
  style_ttl: { dims: number[]; data: number[][][] }
  style_dp: { dims: number[]; data: number[][][] }
}

const SPOKEN = new Set<Language>(languagesOf(modelOf("supertonic")))

// Supertone's own cleaning of the text.
const EMOJI =
  /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F8FF}\u{1F900}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}]+/gu
const REPLACED: [RegExp, string][] = [
  [EMOJI, ""],
  [/[–‑—]/g, "-"],
  [/[_[\]|/#→←]/g, " "],
  [/[“”]/g, '"'],
  [/[‘’´`]/g, "'"],
  [/[♥☆♡©\\]/g, ""],
  [/@/g, " at "],
  [/e\.g\.,/g, "for example, "],
  [/i\.e\.,/g, "that is, "],
  [/ ([,.!?;:'])/g, "$1"],
  [/"{2,}/g, '"'],
  [/'{2,}/g, "'"],
  [/\s+/g, " "],
]

function clean(text: string, runsOn: boolean): string {
  let result = withoutDot(straightened(text)).normalize("NFKD")
  for (const [from, to] of REPLACED) {
    result = result.replace(from, to)
  }
  result = result.trim()
  return /[.!?;:,'"')\]}…。」』】〉》›»]$/.test(result)
    ? result
    : result + (runsOn ? "," : ".")
}

// One of the model's own files, in the shape its makers publish it.
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
const json = <T>(buffer: ArrayBuffer): T =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  JSON.parse(new TextDecoder().decode(buffer)) as T

function gaussian(): number {
  const a = Math.max(1e-4, Math.random())
  return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * Math.random())
}

export function createSupertonic(ort: Runtime, loaded: Loaded): Engine {
  const [durationOf, encoder, estimator, vocoder] = [0, 1, 2, 3].map(
    loaded.session
  )
  const settings = json<Settings>(loaded.data(4))
  // The model's number for each character, by its code point.
  const indexer = json<number[]>(loaded.data(5))
  const style = json<Style>(loaded.data(6))
  const tensor = ({ dims, data }: Style["style_ttl"]) =>
    new ort.Tensor("float32", Float32Array.from(data.flat(2)), dims)
  const voice = tensor(style.style_ttl)
  const pace = tensor(style.style_dp)
  const sampleRate = settings.ae.sample_rate
  // How many samples one step of the model's own picture of the sound spans,
  // and how many numbers describe each step.
  const span = settings.ae.base_chunk_size * settings.ttl.chunk_compress_factor
  const depth = settings.ttl.latent_dim * settings.ttl.chunk_compress_factor

  async function speak(
    text: string,
    language: Language,
    runsOn = false
  ): Promise<Synthesis> {
    const tag = SPOKEN.has(language) ? language : "na"
    const ids: bigint[] = []
    for (const character of `<${tag}>${clean(text, runsOn)}</${tag}>`) {
      const id = indexer[character.codePointAt(0)!]
      // A character the model was never shown is left out.
      if (id !== undefined && id >= 0) {
        ids.push(BigInt(id))
      }
    }
    const textIds = new ort.Tensor("int64", BigInt64Array.from(ids), [
      1,
      ids.length,
    ])
    const textMask = new ort.Tensor(
      "float32",
      new Float32Array(ids.length).fill(1),
      [1, 1, ids.length]
    )
    const predicted = await durationOf!.run({
      text_ids: textIds,
      style_dp: pace,
      text_mask: textMask,
    })
    const seconds = Number((await read(predicted["duration"]!))[0])
    const encoded = await encoder!.run({
      text_ids: textIds,
      style_ttl: voice,
      text_mask: textMask,
    })
    const length = Math.max(1, Math.ceil((seconds * sampleRate) / span))
    let latent: Tensor = new ort.Tensor(
      "float32",
      Float32Array.from({ length: depth * length }, gaussian),
      [1, depth, length]
    )
    const latentMask = new ort.Tensor(
      "float32",
      new Float32Array(length).fill(1),
      [1, 1, length]
    )
    const steps = new ort.Tensor("float32", [STEPS], [1])
    for (let step = 0; step < STEPS; step++) {
      // oxlint-disable-next-line no-await-in-loop -- Each pass starts from the one before.
      const estimated = await estimator!.run({
        noisy_latent: latent,
        text_emb: encoded["text_emb"]!,
        style_ttl: voice,
        latent_mask: latentMask,
        text_mask: textMask,
        current_step: new ort.Tensor("float32", [step], [1]),
        total_step: steps,
      })
      latent.dispose()
      latent = estimated["denoised_latent"]!
    }
    const spoken = await vocoder!.run({ latent })
    latent.dispose()
    encoded["text_emb"]!.dispose()
    const wave = await floats(spoken["wav_tts"]!)
    const samples = wave.slice(
      0,
      Math.min(wave.length, Math.floor(seconds * sampleRate))
    )
    // The model does not say when each word falls; the words share the time
    // by their length.
    const words = alignWords(text, [
      { from: 0, to: samples.length / sampleRate, letters: 1 },
    ])
    return { samples, sampleRate, words }
  }

  return { speak }
}
