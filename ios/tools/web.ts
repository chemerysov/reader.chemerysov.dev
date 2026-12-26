// The parts of the web app that `export.mjs` reads, loaded as one, so that
// they share the one eSpeak NG the export points at the disk.
export * as catalog from "../../src/speech/catalog"
export * as languages from "../../src/speech/languages"
export * as tokens from "../../src/speech/tokens"
export * as samples from "../../src/speech/samples"
export * as detect from "../../src/speech/detect"
export * as segments from "../../src/lib/segments"
export * as chunks from "../../src/speech/chunks"
export * as pauses from "../../src/speech/pauses"
export * as timing from "../../src/speech/timing"
export * as stretching from "../../src/speech/stretch"
export * as phonemes from "../../src/speech/phonemes"
export * as files from "../../src/speech/files"
export * as documents from "../../src/lib/document"
export * as library from "../../src/lib/library"
export * as skips from "../../src/speech/skips"
export * as layout from "../../src/pdf/layout"
export * as pageTexts from "../../src/pdf/text"
export * as printed from "../../src/pdf/printed"
export * as pages from "../../src/pdf/layout.cases"
export * as pdfTags from "../../src/pdf/tags"
export * as pdfTitles from "../../src/pdf/title"

import { readFile } from "node:fs/promises"

import { setDataSource, toPhonemes } from "../../src/speech/espeak/espeak"

// eSpeak NG reads its data from the disk here, and is started now: it loads
// its WebAssembly through the loader that brought this file, which is gone
// once the export has what this file gives.
setDataSource(
  async (file) =>
    new Uint8Array(await readFile(`./public/espeak-ng-data/${file}`))
)
await toPhonemes("ready", "en-US")
