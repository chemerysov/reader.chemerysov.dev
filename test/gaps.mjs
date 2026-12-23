// Reads a long text aloud from the build and reports every silence longer
// than the pauses Reader sets itself, which would be speech that was not
// ready in time. SPEED and DEVICE set how it is read; DUMP=<file> also
// writes what was played as a WAV file.
//   node test/gaps.mjs
import { readFile, writeFile } from "node:fs/promises"

import { serve } from "../tools/serve.mjs"
import { open, readAloud, wav } from "./voices.mjs"

// DIST=<folder> reads from another build.
const own = process.env.BASE ? null : await serve(process.env.DIST)
const base = process.env.BASE ?? own.url
const speed = Number(process.env.SPEED ?? 2)
const [model, voice] = (process.env.VOICE ?? "kokoro/af_heart").split("/")
// The longest pause Reader sets, between paragraphs, with some slack.
const LONGEST = 0.6 / speed + 0.1

const { context, page, errors } = await open({
  device: process.env.DEVICE ?? "auto",
  settings: { voice: { model, voice } },
})
await context.addInitScript(
  (stored) => localStorage.setItem("reader-speed", stored),
  String(speed)
)
await page.goto(`${base}/app/new`, { waitUntil: "load" })
const text = await readFile(
  process.env.TEXT ?? new URL("./fixtures/long.md", import.meta.url),
  "utf8"
)
const began = Date.now()
const { pieces, first } = await readAloud(page, text, 1_200_000)
const heard = pieces.reduce((sum, piece) => sum + piece.seconds, 0)
let late = 0
for (const [i, piece] of pieces.entries()) {
  const before = pieces[i - 1]
  const gap = before === undefined ? 0 : piece.at - before.at - before.seconds
  if (gap > LONGEST) {
    late++
    console.log(`  silence of ${gap.toFixed(2)} s before piece ${i + 1}`)
  }
}
console.log(
  `${pieces.length} pieces, ${heard.toFixed(0)} s heard at ${speed}x in ${((Date.now() - began) / 1000).toFixed(0)} s, first sound after ${(first / 1000).toFixed(1)} s, ${late} late`
)
for (const error of errors.filter((e) => !e.includes("[W:onnxruntime"))) {
  console.log(`  error: ${error.slice(0, 300)}`)
}
if (process.env.DUMP) {
  await writeFile(
    process.env.DUMP,
    wav(
      pieces.flatMap((piece) => piece.samples),
      pieces[0].sampleRate
    )
  )
}
if (late > 0) {
  process.exitCode = 1
}
await context.close()
own?.close()
