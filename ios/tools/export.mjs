// Writes what the iOS app takes from the web app's source, so that the two
// never differ: the catalog of models, voices and languages, franc's tables
// for telling languages apart, and, for the Swift tests, what the web app's
// own code makes of a set of texts (`Core/Tests/ReaderCoreTests/Fixtures/`).
// It also builds the web app's importers, and the extension's reading of a
// page, into scripts that the app runs.
// Run from the repository's root after a change to `src/speech/`,
// `src/lib/segments.ts`, `src/import/` or `extension/src/`:
//
//   node ./ios/tools/export.mjs

import { mkdir, readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { build, runnerImport } from "vite"

const {
  module: {
    catalog,
    languages,
    tokens,
    samples,
    detect,
    segments,
    chunks,
    pauses,
    timing,
    stretching,
    phonemes,
    files,
    documents,
    library,
    skips,
    layout,
    pageTexts,
    printed,
    pages,
    pdfTags,
    pdfTitles,
  },
} = await runnerImport("/ios/tools/web.ts", {
  configFile: false,
  resolve: { tsconfigPaths: true },
})

const RESOURCES = "./ios/Core/Sources/ReaderCore/Resources"
const FIXTURES = "./ios/Core/Tests/ReaderCoreTests/Fixtures"
await mkdir(RESOURCES, { recursive: true })
await mkdir(FIXTURES, { recursive: true })
const write = (path, value) => writeFile(path, `${JSON.stringify(value)}\n`)

// The importers, which the app runs as they are (`Importer.swift`), and what
// reads a website open in the app (`SiteReading.swift`).
for (const [entry, name, folder] of [
  ["./ios/tools/importers.ts", "importers", RESOURCES],
  ["./extension/src/in-app.tsx", "site", "./ios/App/Resources"],
]) {
  await build({
    configFile: false,
    logLevel: "error",
    mode: "production",
    oxc: { jsx: { development: false } },
    resolve: { tsconfigPaths: true },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      lib: {
        entry,
        formats: ["iife"],
        name: `Reader_${name}`,
        fileName: () => `${name}.js`,
      },
      outDir: folder,
      emptyOutDir: false,
      copyPublicDir: false,
      target: "es2022",
    },
  })
}

// The catalog. The sounds' numbers are read back through `encode`, which is
// all the web app shows of its list.
const symbols = {}
const kittenOnly = []
for (let point = 1; point < 0x30000; point++) {
  if (point >= 0xd800 && point <= 0xdfff) {
    continue
  }
  const symbol = String.fromCodePoint(point)
  const [id] = tokens.encode(symbol, "kitten")
  if (id !== undefined) {
    symbols[symbol] = id
    if (tokens.encode(symbol, "kokoro").length === 0) {
      kittenOnly.push(symbol)
    }
  }
}
await write(`${RESOURCES}/catalog.json`, {
  languages: languages.LANGUAGE_CODES.map((code) => ({
    code,
    ...languages.LANGUAGES[code],
  })),
  models: catalog.MODELS,
  defaultVoice: catalog.DEFAULT_VOICE,
  symbols,
  kittenOnly,
  samples: samples.SAMPLES,
})

// franc's tables: every script it knows, as ranges of code points, and the
// runs of three letters of the languages Reader asks it about.
const franc = (name) =>
  import(pathToFileURL(resolve(`./node_modules/franc/${name}.js`)).href)
const [{ expressions }, { data }] = await Promise.all([
  franc("expressions"),
  franc("data"),
])
const asked = new Set(
  Object.values(languages.LANGUAGES).flatMap((entry) =>
    entry.franc === undefined ? [] : [entry.franc]
  )
)
const rangesOf = (expression) => {
  const one = new RegExp(expression.source)
  const ranges = []
  let open = null
  for (let point = 0; point < 0x40000; point++) {
    const inside =
      (point < 0xd800 || point > 0xdfff) &&
      one.test(String.fromCodePoint(point))
    if (inside && open === null) {
      open = point
    } else if (!inside && open !== null) {
      ranges.push([open, point - 1])
      open = null
    }
  }
  return ranges
}
await write(`${RESOURCES}/franc.json`, {
  expressions: Object.entries(expressions).map(([name, expression]) => ({
    name,
    ranges: rangesOf(expression),
  })),
  data: Object.entries(data).map(([name, models]) => ({
    name,
    languages: Object.entries(models)
      .filter(([code]) => asked.has(code))
      .map(([code, trigrams]) => ({ code, trigrams })),
  })),
})

// What the web app's code makes of a set of texts.
const long = await readFile("./test/fixtures/long.md", "utf8")
const TEXTS = [
  long,
  ...Object.values(samples.SAMPLES),
  "Dr. Okafor met J. R. R. Tolkien at 3:05 p.m. in the U.S. It cost $12.50, not £1. See https://example.com/a.b?c=d for more. No. 5 is alive, cf. Fig. 2 and pp. 3-7.",
  "In 1998 it cost $12.50 at 3:05. 1,250 people, 5280 feet, 2.5 times; the 1990s, the 2000s and 1905. $5 million! Yeah, etc. and so on.",
  "It does not infringe provided that it is acknowledged. It has been read, in which it would have been a “fair” deal, a (small) part of the work with a … of it at a time.",
  "He said Слава Україні twice, then «привіт» once. 你好，世界。これは日本語の文です。한국어 문장입니다.",
  'She asked, "Is it ready?" He replied: "Not yet (give it an hour) — maybe two." Then… silence.\n\nA new paragraph begins here.\nAnd a new line follows it; with a clause, another clause, and a third: the end.',
  "مرحبا بالعالم. هذا نص عربي قصير؟ نعم، إنه كذلك.",
  "यह हिंदी का एक वाक्य है। यह दूसरा वाक्य है।",
  "Αυτή είναι μια ελληνική πρόταση. Και μια δεύτερη.",
  "Ceci est une phrase française. Voilà l'été, déjà ! Qu'en pensez-vous ?",
  "Це українське речення з літерами і, ї, є та ґ. Друге речення коротше.",
  "Это русское предложение, в котором есть буквы ы, э и ё. Второе короче.",
  "Zażółć gęślą jaźń. To jest drugie zdanie po polsku, nieco dłuższe niż pierwsze.",
  "----\n\n* * *\n\n1. First item\n2. Second item, which runs on for a while, long enough to pass the limit of a single piece so that it must be cut at a clause break, or failing that at a space, and never in the middle of a word unless there is no other way at all to cut it, which in ordinary prose does not happen, though in a web address it might, and so the rule exists for that case too, even if it is rarely used in practice by anyone.",
  "Supercalifragilisticexpialidocious".repeat(12),
  "Mr. and Mrs. Smith live at St. James's, vs. Ms. Jones of Mt. Olive. Prof. Lee, Jr. said i.e. that, e.g. this. The U.N. met. X's and Y's. 90s kids say MP's.",
  "Temperatures of -5 to 10 °C, 3–4 times; a ratio of 1:2:3 at 12:30:45. Call 555-1234. Version 1.2.3 is out.",
  "",
  "   \n\n  ",
  "One.",
  "no capital here. still two sentences? yes! OK.",
  // The dots that open the items of a list.
  "● Kept the registers of the boats.",
  "▪ Wrote the yearly report.",
  // Names, and a line that ends without a mark.
  "Plato’s Crito, Cicero and the Himalayas: Rousseau, Goethe, NIETZSCHE",
  "Reading Wittgenstein in Stuttgart",
  // The apostrophe as different programs write it.
  "The companyʼs plan, the consumer’s choice, the state′s tax, donʼt, it＇s, we`ll and the city ’s own; lʼhomme, компʼютер.",
]

const sentenceCases = TEXTS.map((text) => ({
  text,
  spans: segments.sentencesOf(text),
}))

const offsets = (text) =>
  [0, 1, 7, 20, 55, 130, 300, text.length - 1, text.length].filter(
    (offset) => offset >= 0 && offset <= text.length
  )

const languageOf = (text) => detect.detectLanguage(text)

const chunkCases = TEXTS.map((text) => {
  const language = languageOf(text)
  const pieces = chunks.chunksOf(text, language)
  return {
    text,
    language,
    chunks: pieces,
    pauses: pieces
      .slice(1)
      .map((piece, i) => pauses.pauseBetween(text, pieces[i], piece)),
    across: pieces.map((piece) => pauses.pauseAcross(piece.text)),
  }
})

// Each sentence once, in the language of its text.
const sentences = new Map()
for (const { chunks: pieces } of chunkCases) {
  for (const piece of pieces) {
    sentences.set(`${piece.language}\n${piece.text}`, piece)
  }
}
const phonemeCases = []
for (const { text, language, runsOn } of sentences.values()) {
  for (const british of language === "en" ? [false, true] : [false]) {
    // oxlint-disable-next-line no-await-in-loop -- eSpeak NG speaks one at a time.
    const said = await phonemes.phonemize(text, language, british, runsOn)
    phonemeCases.push({
      text,
      language,
      runsOn,
      british,
      phonemes: said,
      kokoro: tokens.encode(said, "kokoro"),
      kitten: tokens.encode(said, "kitten"),
    })
  }
}

// A voice, a noise and a silence, as speech has; made here once, so that
// both sides stretch the very same samples.
const signal = new Float32Array(7000)
let state = 12345
for (let i = 0; i < signal.length; i++) {
  state = (state * 1103515245 + 12345) % 2147483648
  const noise = state / 2147483648 - 0.5
  const voiced = Math.sin(i * 0.071) * 0.4 + Math.sin(i * 0.013) * 0.2
  signal[i] =
    i > 3000 && i < 3600 ? 0 : voiced + noise * (i > 5000 ? 0.3 : 0.02)
}

const spokenCases = [
  {
    ids: [0, 50, 51, 16, 60, 4, 16, 70, 71, 72, 0],
    durations: [3, 2, 2, 1, 5, 4, 1, 2, 2, 2, 6],
    rate: 40,
  },
  { ids: [0, 0, 16, 16, 0], durations: [1, 1, 1, 1, 1], rate: 40 },
  { ids: [0, 43, 44, 45], durations: [2, 3], rate: 80 },
]

// Texts whose words are not all said one for one, as eSpeak NG says them, each
// sound taken to last as long as the last figure of its number.
const pieceCases = []
for (const text of [
  "In 1998 it cost $12.50 at 3:05, for 1,250 people.",
  "The stretched-out legs of a curve-armed chair, in 1930 and later.",
  "[24 Mar 1930] Crito 49b, pp. 3-7: see https://example.com/a.b?c=d now.",
  "Dr. Okafor met J. R. R. Tolkien — * — at 3 p.m. in the U.S.",
  "He said Слава Україні 3 times.",
]) {
  // oxlint-disable-next-line no-await-in-loop -- eSpeak NG speaks one at a time.
  const ids = tokens.encode(await phonemes.phonemize(text, "en"), "kokoro")
  const durations = ids.map((id) => 1 + (id % 10))
  const pieces = []
  for (const piece of timing.piecesOf(text)) {
    pieces.push({
      ...piece,
      sounds: tokens
        .encode(
          // oxlint-disable-next-line no-await-in-loop -- As above.
          await phonemes.phonemize(text.slice(piece.start, piece.end), "en"),
          "kokoro"
        )
        .filter(tokens.isSound),
    })
  }
  const spoken = timing.spokenWords(ids, durations, 40)
  pieceCases.push({
    text,
    ids,
    durations,
    needed: timing.needsPieces(text, spoken),
    pieces,
    words: timing.alignPieces(text, spoken, timing.soundsOfWords(ids), pieces),
  })
}

const setups = catalog.MODELS.flatMap((model) =>
  model.voices.flatMap((voice) =>
    voice.languages.map((language) => ({
      model: model.id,
      voice: voice.id,
      language,
      device: "wasm",
    }))
  )
)

const choices = [
  { voice: catalog.DEFAULT_VOICE, byLanguage: {} },
  { voice: { model: "kitten-nano", voice: "otis" }, byLanguage: {} },
  {
    voice: { model: "kitten-mini", voice: "max" },
    byLanguage: { de: { model: "kokoro", voice: "af_heart" } },
  },
  {
    voice: { model: "supertonic", voice: "M2" },
    byLanguage: { fr: { model: "kokoro", voice: "ff_siwis" } },
  },
  {
    voice: { model: "gone", voice: "nobody" },
    byLanguage: { it: { model: "kitten-mini", voice: "giulia" } },
  },
]

// Texts in Markdown, and texts that only look like it.
const MARKDOWN = [
  long,
  "# A heading\n\nA paragraph with *emphasis*, **strength**, ~~a deletion~~ and `code`.\nIts second line.\n\n> A quotation\n> of two lines.\n\n- one\n- two\n  - nested\n\n1. first\n2. second\n\n---\n\nThe end.",
  "A [link](https://example.com/page) and an ![image of a cat](cat.png), then a bare https://example.com address.",
  "![](picture:1.jpg#600x400)\n\n# A book\n\nWords, ![a sign](picture:2.png#20x20) and more.\n\n![The map of the coast](picture:3.jpg#1200x911)\n\nAfter the map.",
  "| Voice | Speed |\n| --- | ---: |\n| Marigold | 2x |\n| Otis | 1.5x |\n\nAfter the table.",
  "| Market | People, m | Spending |\n|---|---:|---:|\n| Germany | 83.5 | 33.1 |\n| Malta | | 21.6 |\n| **France** | 69.0 | `26.5` |",
  "| Rule | What it requires | Relief |\n|---|---|---|\n| Product safety | A kit for ages 14 and over is an ordinary product. An operator must be named. | None |\n| Guarantee | At least two years | None. Longer in some states |",
  "| Oak | 12 | 30 |\n|---|---|---|\n| Elm | 9 | 22 |\n\n| Can it be chosen? | Whose law | Note |\n|---|---|---|\n| No | The buyer's, wherever the seller is | See [32] |\n| Yes | The one the contract names, in every case | |",
  "```js\nconst a = 1\nconsole.log(a)\n```\n\nText after code.",
  "- [x] done\n- [ ] not done\n\nA line  \nbroken hard.",
  "Plain text.\nWith two lines.\n\n    And an indented one.\n\nNothing here is Markdown, not even 1999. That year.",
  "1999. A year opens this paragraph, which is no list.",
  "2. A list that starts at two\n3. and goes on",
  "Text with <b>tags</b> shown as typed.\n\n<div>A block of it.</div>",
  "The stair was steep.[1] It was old.\n\n> [1] It was rebuilt in 1911.\n>\n> - Twice.\n\n> [see] a quotation that is no note\n\n![The lamp](picture:1.png#96x64)\n\nThe end.[\\*]\n\n> [\\*] Of the *first* part.",
  "Setext heading\n==============\n\nBody text under it.",
  "*",
  "",
]

// Texts with marks that point to a note or a source, and with brackets.
const MARKED = [
  "Sets rose 18% [7]. Revenue rose too.³ The market [11, 10, 12] . That",
  "as shown [4–6], and [a] here[note 2]; a claim[citation needed] and a note[^1].",
  "the [sic] spelling of [1998] papers, the claim¹ holds.²³ An area of 5 m² and 10² items†",
  "as was found.3 Then came more,12 and “so on.”4\nSee Fig.3 and No.5 of 2019.5 and version.2024 too",
  "A kit (of 300 bricks) costs £60 [see below]. Outer (with (inner) parts) text.",
  "f(x) under Article 16(c) applies. An open (bracket\nthat never) closes",
  "Growth held [7]. (See the appendix.) It ended.² Читання (вголос) допомагає.[3]",
  long,
]
const PAGE = { width: 600, height: 800 }
const READS = {
  captions: true,
  footnotes: false,
  tables: true,
  references: false,
  formulas: false,
  charts: false,
  pictures: false,
  running: false,
  marks: false,
}
const ALL = Object.fromEntries(Object.keys(READS).map((key) => [key, true]))

// Titles as PDFs give them: some say something, some were written in by a
// program for want of one.
const GIVEN = [
  "Selling Kits Abroad",
  "Introduction to Node.js",
  "Version 2.0 of the plan",
  "  Padded  ",
  "preview.html",
  "report-final.docx",
  "Microsoft Word - report.docx",
  "slides.PPTX",
  "Untitled",
  "untitled-3",
  "Untitled document",
  "Document1",
  "Presentation 2",
  "about:blank",
  "http://localhost:8011/app/",
  "localhost:6012/report",
  "127.0.0.1:5500/index",
  "file:///Users/someone/page",
  "/tmp/out",
  "C:\\Users\\someone\\out",
  "ab",
  "",
]

await write(`${FIXTURES}/parity.json`, {
  pdfTitles: GIVEN.map((given) => ({
    given,
    title: pdfTitles.givenTitle(given),
  })),
  skips: MARKED.flatMap((text) =>
    [
      { marks: false, parentheses: false, brackets: false },
      { marks: true, parentheses: false, brackets: false },
      { marks: false, parentheses: true, brackets: false },
      { marks: false, parentheses: false, brackets: true },
      { marks: true, parentheses: true, brackets: true },
    ].map((each) => ({
      text,
      ...each,
      said: skips.silenced(text, each),
      chunks: chunks.chunksOf(text, "en", 0, text.length, each),
    }))
  ),
  layout: pages.CASES.map(({ name, words, regions, tags }) => {
    // As they are before the layout marks the raised ones among them.
    const given = structuredClone(words)
    const blocks =
      tags === undefined
        ? layout.layOut(words, PAGE, regions)
        : pdfTags.byTags(words, tags, PAGE)
    const text = pageTexts.pageText(blocks, READS)
    return {
      name,
      words: given,
      regions,
      ...(tags !== undefined && { tags }),
      kinds: blocks.map((block) => block.kind),
      tables: blocks.flatMap((block) =>
        block.table === undefined
          ? []
          : [
              {
                header: block.table.header,
                rows: block.table.rows.map((row) =>
                  row.map((cell) =>
                    cell
                      .map((line) => line.words.map((w) => w.text).join(" "))
                      .join(" ")
                  )
                ),
              },
            ]
      ),
      spoken: text.spoken,
      // With everything read that can be.
      all: pageTexts.pageText(blocks, ALL).spoken,
      places: text.places.map(({ at, end, isName }) => [
        at,
        end,
        isName ? 1 : 0,
      ]),
      copied: printed.copied(
        printed.printedOf(blocks, text).map((piece) => ({
          page: 0,
          piece,
          from: 0,
          to: piece.word.text.length,
        }))
      ),
    }
  }),
  markdown: MARKDOWN.map((text) => {
    const { markdown, spoken } = documents.toDocument(text)
    // With all of it switched off that can be.
    const { spoken: less } = documents.toDocument(text, 0, {
      readFootnotes: false,
      readMarks: true,
      readPictures: false,
      readTables: false,
    })
    return { text, markdown, spoken, less }
  }),
  titles: [...TEXTS, ...MARKDOWN].map((text) => ({
    text,
    title: library.titleOf(text),
    preview: library.previewOf(text),
  })),
  normalizeEnglish: TEXTS.map((text) => [
    text,
    phonemes.normalizeEnglish(text),
  ]),
  runs: TEXTS.flatMap((text) =>
    ["en", "uk", "ja"].map((language) => ({
      text,
      language,
      runs: phonemes.runsOf(text, language),
    }))
  ),
  detect: [
    ...TEXTS,
    ...TEXTS.flatMap((text) =>
      segments.sentencesOf(text).map((span) => text.slice(span.start, span.end))
    ),
  ].flatMap((text) =>
    ["en", "ru"].map((fallback) => ({
      text,
      fallback,
      language: detect.detectLanguage(text, fallback),
      script: detect.scriptOf(text),
      sentence: detect.languageOfSentence(text, fallback),
    }))
  ),
  sentences: sentenceCases,
  sentenceAt: TEXTS.flatMap((text) =>
    offsets(text).map((offset) => ({
      text,
      offset,
      span: segments.sentenceAt(text, offset),
    }))
  ),
  wholeWords: TEXTS.flatMap((text) =>
    offsets(text).flatMap((from) =>
      [from, from + 3, from + 40].map((to) => ({
        text,
        from,
        to,
        span: segments.wholeWords(text, from, to),
      }))
    )
  ),
  chunks: chunkCases,
  phonemes: phonemeCases,
  spokenWords: spokenCases.map((each) => ({
    ...each,
    words: timing.spokenWords(each.ids, each.durations, each.rate),
  })),
  align: TEXTS.flatMap((text) =>
    segments
      .sentencesOf(text)
      .slice(0, 6)
      .flatMap((span) => {
        const sentence = text.slice(span.start, span.end)
        return [
          [{ from: 0, to: 2.5, letters: 1 }],
          [
            { from: 0.1, to: 0.4, letters: 3 },
            { from: 0.5, to: 1.1, letters: 7 },
            { from: 1.4, to: 1.5, letters: 2 },
          ],
        ].map((words) => ({
          text: sentence,
          spoken: words,
          words: timing.alignWords(sentence, words),
        }))
      })
  ),
  pieces: pieceCases,
  stretch: {
    input: [...signal],
    cases: [
      [0.75, 24000],
      [1.25, 24000],
      [2, 24000],
      [3.5, 24000],
      [4, 24000],
      [1.5, 44100],
    ].map(([speed, rate]) => ({
      speed,
      rate,
      output: [...stretching.stretch(signal, speed, rate).samples],
      places: [0, 0.01, 0.02, 0.05, 0.1].map(
        stretching.stretch(signal, speed, rate).placeAt
      ),
    })),
  },
  voiceFor: choices.flatMap((choice) =>
    ["en", "de", "fr", "it", "uk", "ja", "sw"].map((language) => ({
      choice,
      language,
      ...catalog.voiceFor(choice, language),
    }))
  ),
  files: setups.map((setup) => ({
    setup,
    files: files.filesOf(setup),
    megabytes: files.megabytesOf(setup),
  })),
})
