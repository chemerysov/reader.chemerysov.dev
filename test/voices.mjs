// Reads a sentence aloud with each model, from the build (pnpm build first),
// and reports what came out: how long the speech is, how long it took to make
// and how the pauses between its pieces fell. DUMP=<folder> also writes each
// reading there as a WAV file, to be listened to by a speech recogniser, not
// by a person. ONLY=<part of a name> runs the cases whose name has it;
// DEVICE=wasm keeps the models off the graphics card.
//   node test/voices.mjs
import { mkdir, writeFile } from "node:fs/promises"

import { chromium, firefox, webkit } from "playwright"

import { MODELS, serve } from "../tools/serve.mjs"
import { muted, muteWebAudio } from "./silence.mjs"

const ENGLISH =
  "Reader turns text into speech on your own device. Nothing you paste here is sent anywhere, and the voices are open models that anyone can inspect."

export const CASES = [
  { name: "kokoro-heart", voice: ["kokoro", "af_heart"], text: ENGLISH },
  { name: "kokoro-george", voice: ["kokoro", "bm_george"], text: ENGLISH },
  {
    name: "kokoro-spanish",
    voice: ["kokoro", "af_heart"],
    text: "La lectura en voz alta ayuda a comprender mejor los textos largos y difíciles.",
  },
  {
    name: "kokoro-ukrainian",
    voice: ["kokoro", "af_heart"],
    text: "Читання вголос допомагає краще розуміти довгі та складні тексти.",
  },
  {
    name: "kokoro-chinese",
    voice: ["kokoro", "af_heart"],
    text: "大声朗读有助于更好地理解又长又难的文章。",
  },
  { name: "nano-eleanor", voice: ["kitten-nano", "eleanor"], text: ENGLISH },
  {
    name: "nano-russian",
    voice: ["kitten-nano", "eleanor"],
    text: "Чтение вслух помогает лучше понимать длинные и сложные тексты.",
  },
  { name: "mini-eleanor", voice: ["kitten-mini", "eleanor"], text: ENGLISH },
  {
    name: "mini-german",
    voice: ["kitten-mini", "eleanor"],
    text: "Lautes Lesen hilft, lange und schwierige Texte besser zu verstehen.",
  },
  { name: "supertonic-f1", voice: ["supertonic", "F1"], text: ENGLISH },
  {
    name: "supertonic-ukrainian",
    voice: ["supertonic", "F1"],
    text: "Читання вголос допомагає краще розуміти довгі та складні тексти.",
  },
]

/** A WAV file of mono samples. */
export function wav(samples, sampleRate) {
  const data = Buffer.alloc(44 + samples.length * 2)
  data.write("RIFF", 0)
  data.writeUInt32LE(36 + samples.length * 2, 4)
  data.write("WAVEfmt ", 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(sampleRate, 24)
  data.writeUInt32LE(sampleRate * 2, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write("data", 36)
  data.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) {
    data.writeInt16LE(
      Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767),
      44 + i * 2
    )
  }
  return data
}

/**
 * Keeps every piece of audio the page plays, with when it was to start, in
 * `window.pieces`, by wrapping the call that starts it.
 */
export function keepAudio() {
  // oxlint-disable-next-line typescript/unbound-method -- Called below with the node as this.
  const start = AudioBufferSourceNode.prototype.start
  window.pieces = []
  AudioBufferSourceNode.prototype.start = function (...args) {
    window.audio = this.context
    window.pieces.push({
      at: args[0] ?? this.context.currentTime,
      asked: this.context.currentTime,
      seconds: this.buffer.duration,
      sampleRate: this.buffer.sampleRate,
      samples: this.buffer.getChannelData(0).slice(),
    })
    return start.apply(this, args)
  }
}

/**
 * A browser on the build at `base`, silent, new each time as on a first
 * visit, with the reader's settings given. The models come from the build's
 * server, which keeps them on disk, in place of Hugging Face.
 */
export async function open(base, { device = "auto", settings = {} } = {}) {
  const engine = process.env.ENGINE ?? "chromium"
  const context = await { chromium, firefox, webkit }[
    engine
  ].launchPersistentContext("", {
    ...muted[engine],
    ...(engine === "chromium" && {
      // The new headless mode, which has the graphics card.
      channel: "chromium",
      args: [
        ...muted.chromium.args,
        "--enable-unsafe-webgpu",
        "--use-angle=metal",
      ],
    }),
    viewport: { width: 1280, height: 800 },
  })
  await context.route("https://huggingface.co/**", (route) =>
    route.fulfill({
      status: 302,
      headers: {
        location: `${base}${MODELS}${route.request().url()}`,
        "access-control-allow-origin": "*",
      },
    })
  )
  await context.addInitScript(muteWebAudio)
  await context.addInitScript(keepAudio)
  await context.addInitScript(
    (stored) => localStorage.setItem("reader-settings", stored),
    JSON.stringify({ device, ...settings })
  )
  const page = context.pages()[0] ?? (await context.newPage())
  const errors = []
  page.on("pageerror", (error) => errors.push(String(error)))
  page.on(
    "console",
    (message) => message.type() === "error" && errors.push(message.text())
  )
  return { context, page, errors }
}

/** Reads `text` aloud to its end, and returns the pieces played. */
export async function readAloud(page, text, timeout = 600_000) {
  await page.evaluate(() => {
    window.pieces.length = 0
  })
  await page.getByLabel("Text to read aloud").fill(text)
  const began = Date.now()
  await page.getByRole("button", { name: "Read aloud" }).click()
  await page.getByRole("button", { name: "Pause" }).waitFor({ timeout })
  await page.waitForFunction(() => window.pieces.length > 0, null, { timeout })
  const first = Date.now() - began
  await page.getByRole("button", { name: "Read aloud" }).waitFor({ timeout })
  const pieces = await page.evaluate(() =>
    window.pieces.map(({ at, asked, seconds, sampleRate, samples }) => ({
      at,
      asked,
      seconds,
      sampleRate,
      samples: Array.from(samples),
    }))
  )
  return { pieces, first }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const own = process.env.BASE ? null : await serve()
  const base = process.env.BASE ?? own.url
  const only = process.env.ONLY
  const dump = process.env.DUMP
  if (dump) {
    await mkdir(dump, { recursive: true })
  }
  for (const each of CASES.filter((c) => !only || c.name.includes(only))) {
    const [model, voice] = each.voice
    const { context, page, errors } = await open(base, {
      device: process.env.DEVICE ?? "auto",
      settings: { voice: { model, voice } },
    })
    try {
      await page.goto(base, { waitUntil: "load" })
      const { pieces, first } = await readAloud(page, each.text)
      const seconds = pieces.reduce((sum, piece) => sum + piece.seconds, 0)
      const gaps = pieces
        .slice(1)
        .map((piece, i) =>
          (piece.at - pieces[i].at - pieces[i].seconds).toFixed(2)
        )
      const status = await page.locator("header").innerText()
      console.log(
        `${each.name}: ${pieces.length} pieces, ${seconds.toFixed(1)} s, first sound after ${(first / 1000).toFixed(1)} s, gaps ${gaps.join(" ")} | ${status.replaceAll("\n", " ")}`
      )
      if (dump && pieces.length > 0) {
        await writeFile(
          `${dump}/${each.name}.wav`,
          wav(
            pieces.flatMap((piece) => [
              ...piece.samples,
              ...Array.from(
                { length: Math.round(piece.sampleRate * 0.2) },
                () => 0
              ),
            ]),
            pieces[0].sampleRate
          )
        )
      }
      for (const error of errors) {
        console.log(`  error: ${error.slice(0, 300)}`)
      }
    } catch (error) {
      console.log(`${each.name}: FAIL ${String(error).slice(0, 300)}`)
      for (const logged of errors) {
        console.log(`  error: ${logged.slice(0, 300)}`)
      }
      process.exitCode = 1
    } finally {
      await context.close()
    }
  }
  own?.close()
}
