// Kokoro and Kitten TTS 2: the same kind of model, taking the sounds of the
// text and a voice's style, and returning the speech with how long each sound
// lasts.

import { findVoice } from "../catalog"
import { splitLong } from "../chunks"
import type { Setup } from "../files"
import type { Language } from "../languages"
import { readNpz } from "../npz"
import { phonemize } from "../phonemes"
import {
  alignPieces,
  alignWords,
  needsPieces,
  type Piece,
  piecesOf,
  soundsOfWords,
  spokenWords,
  type WordTiming,
} from "../timing"
import { encode, isSound, MAX_TOKENS, PAD, type Vocabulary } from "../tokens"
import {
  type Engine,
  fade,
  floats,
  join,
  type Loaded,
  read,
  type Runtime,
  type Synthesis,
} from "./engine"

const SAMPLE_RATE = 24_000
const STYLE_SIZE = 256
// Kitten ends what it is given with this mark, as it was trained.
const KITTEN_END = 10
// Between two halves of a sentence too long to speak in one pass.
const JOIN_SECONDS = 0.1

export function createStyleTts(
  ort: Runtime,
  setup: Setup,
  loaded: Loaded
): Engine {
  const kitten = setup.model !== "kokoro"
  const vocabulary: Vocabulary = kitten ? "kitten" : "kokoro"
  const session = loaded.session(0)
  // A style for every length of input, one row each.
  const styles = kitten
    ? readNpz(loaded.data(1)).get(setup.voice)
    : new Float32Array(loaded.data(1))
  if (styles === undefined) {
    throw new Error(`The voice ${setup.voice} is not in its file.`)
  }
  const british =
    findVoice({ model: setup.model, voice: setup.voice })?.voice.british ===
    true

  async function run(ids: number[]) {
    const tokens = kitten ? [PAD, ...ids, KITTEN_END, PAD] : [PAD, ...ids, PAD]
    const rows = styles!.length / STYLE_SIZE
    const row = Math.min(kitten ? tokens.length - 1 : ids.length, rows - 1)
    const outputs = await session.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(tokens, BigInt), [
        1,
        tokens.length,
      ]),
      style: new ort.Tensor(
        "float32",
        styles!.subarray(row * STYLE_SIZE, (row + 1) * STYLE_SIZE),
        [1, STYLE_SIZE]
      ),
      speed: new ort.Tensor("float32", [1], [1]),
    })
    const waveform = (outputs["waveform"] ?? outputs[session.outputNames[0]!])!
    const durations = outputs["durations"]
    const samples = await floats(waveform)
    const lengths =
      durations === undefined ? null : Array.from(await read(durations), Number)
    return { tokens, samples, lengths }
  }

  /** Each piece of a text with the sounds it has when it is said alone. */
  async function saidAlone(text: string, language: Language): Promise<Piece[]> {
    const pieces: Piece[] = []
    for (const { start, end } of piecesOf(text)) {
      const sounds = encode(
        // oxlint-disable-next-line no-await-in-loop -- eSpeak NG speaks one at a time.
        await phonemize(text.slice(start, end), language, british),
        vocabulary
      ).filter(isSound)
      pieces.push({ start, end, sounds })
    }
    return pieces
  }

  async function speak(
    text: string,
    language: Language,
    runsOn = false
  ): Promise<Synthesis> {
    const ids = encode(
      await phonemize(text, language, british, runsOn),
      vocabulary
    )
    if (ids.length === 0) {
      return {
        samples: new Float32Array(0),
        sampleRate: SAMPLE_RATE,
        words: [],
      }
    }
    if (ids.length > MAX_TOKENS - 1 && text.length > 1) {
      return inHalves(text, language, runsOn)
    }
    const { tokens, samples, lengths } = await run(ids.slice(0, MAX_TOKENS - 1))
    const total = lengths?.reduce((sum, length) => sum + length, 0) ?? 0
    if (lengths === null || total <= 0) {
      return { samples: samples.slice(), sampleRate: SAMPLE_RATE, words: [] }
    }
    // The silence the model puts before the first sound and after the last
    // is cut, so that the player sets every pause between pieces itself. A
    // soft first sound begins up to a step and a half early, by the model's
    // own count.
    const perUnit = samples.length / total
    const lead = Math.round(Math.max(0, lengths[0]! - 2) * perUnit)
    const trail = Math.round(Math.max(0, lengths.at(-1)! - 1) * perUnit)
    const kept =
      lead + trail < samples.length
        ? samples.slice(lead, samples.length - trail)
        : samples.slice()
    fade(kept, SAMPLE_RATE)
    const offset = lead / SAMPLE_RATE
    const spoken = spokenWords(
      tokens,
      lengths,
      total / (samples.length / SAMPLE_RATE)
    )
    const timed = needsPieces(text, spoken)
      ? alignPieces(
          text,
          spoken,
          soundsOfWords(tokens),
          await saidAlone(text, language)
        )
      : alignWords(text, spoken)
    const words = timed.map(({ start, end, from, to }) => ({
      start,
      end,
      from: Math.max(0, from - offset),
      to: Math.max(0, to - offset),
    }))
    return { samples: kept, sampleRate: SAMPLE_RATE, words }
  }

  // A sentence with more sounds than the model takes is spoken as two.
  async function inHalves(
    text: string,
    language: Language,
    runsOn: boolean
  ): Promise<Synthesis> {
    const parts = splitLong(
      text,
      { start: 0, end: text.length },
      Math.ceil(text.length / 2)
    )
    const samples: Float32Array[] = []
    const words: WordTiming[] = []
    let seconds = 0
    for (const [i, part] of parts.entries()) {
      // oxlint-disable-next-line no-await-in-loop -- The model runs one at a time.
      const spoken = await speak(
        text.slice(part.start, part.end),
        language,
        runsOn || i < parts.length - 1
      )
      for (const word of spoken.words) {
        words.push({
          start: word.start + part.start,
          end: word.end + part.start,
          from: word.from + seconds,
          to: word.to + seconds,
        })
      }
      const gap = new Float32Array(Math.round(JOIN_SECONDS * SAMPLE_RATE))
      samples.push(spoken.samples, gap)
      seconds += (spoken.samples.length + gap.length) / SAMPLE_RATE
    }
    return { samples: join(samples), sampleRate: SAMPLE_RATE, words }
  }

  return { speak }
}
