// eSpeak NG, which turns text in a hundred languages into the sounds it is
// spoken with. Its data is fetched a language at a time, from this site.

import type { EspeakModule } from "./espeak-ng.mjs"

/** Reads a file of ./public/espeak-ng-data/. */
export type DataSource = (file: string) => Promise<Uint8Array>

let source: DataSource = async (file) => {
  const response = await fetch(`/espeak-ng-data/${file}`)
  if (!response.ok) {
    throw new Error(`Could not load ${file} (${response.status}).`)
  }
  return new Uint8Array(await response.arrayBuffer())
}

/** Reads the data from somewhere else, as the tests do from the disk. */
export function setDataSource(from: DataSource) {
  source = from
}

const ROOT = "/espeak-ng-data"
const CORE = ["phondata", "phonindex", "phontab", "intonations"]

type Engine = {
  module: EspeakModule
  /** The definition of each voice, by its path under lang/. */
  voices: Map<string, string>
  dictionaries: Map<string, Promise<void>>
}

let engine: Promise<Engine> | null = null

async function start(): Promise<Engine> {
  const [{ default: createModule }, lang, ...core] = await Promise.all([
    import("./espeak-ng.mjs"),
    source("lang.json"),
    ...CORE.map(source),
  ])
  const module = await createModule()
  module.FS.mkdir(ROOT)
  for (const [i, name] of CORE.entries()) {
    module.FS.writeFile(`${ROOT}/${name}`, core[i]!)
  }
  const files: unknown = JSON.parse(new TextDecoder().decode(lang))
  if (typeof files !== "object" || files === null) {
    throw new Error("eSpeak NG's languages did not load.")
  }
  const made = new Set<string>()
  const voices = new Map<string, string>()
  for (const [path, text] of Object.entries(files)) {
    const parts = path.split("/")
    for (let depth = 1; depth < parts.length; depth++) {
      const dir = `${ROOT}/${parts.slice(0, depth).join("/")}`
      if (!made.has(dir)) {
        module.FS.mkdir(dir)
        made.add(dir)
      }
    }
    if (typeof text === "string") {
      module.FS.writeFile(`${ROOT}/${path}`, text)
      voices.set(parts.at(-1)!, text)
    }
  }
  if (module.ccall("reader_start", "number", ["string"], [ROOT]) <= 0) {
    throw new Error("eSpeak NG did not start.")
  }
  return { module, voices, dictionaries: new Map() }
}

// A voice names its dictionary, or uses the one of its language.
function dictionaryOf(definition: string): string {
  const named = /^dictionary\s+(\S+)/m.exec(definition)?.[1]
  const language = /^language\s+([a-z]+)/m.exec(definition)?.[1]
  return named ?? language ?? "en"
}

function loadDictionary(espeak: Engine, name: string): Promise<void> {
  let loading = espeak.dictionaries.get(name)
  if (loading === undefined) {
    loading = source(`${name}_dict`).then((data) =>
      espeak.module.FS.writeFile(`${ROOT}/${name}_dict`, data)
    )
    espeak.dictionaries.set(name, loading)
    // Tried again the next time it is needed.
    loading.catch(() => espeak.dictionaries.delete(name))
  }
  return loading
}

const IPA = 0x02
// Joins the letters of one sound with ^, as "t^ʃ", so that they can be told
// from two sounds side by side.
const TIED = IPA | 0x80 | ("^".charCodeAt(0) << 8)

/**
 * The sounds of a stretch of text without punctuation, in the International
 * Phonetic Alphabet, as the eSpeak NG voice (`en-US`, `uk`, `cmn`) says it.
 */
export async function toPhonemes(text: string, voice: string): Promise<string> {
  engine ??= start()
  engine.catch(() => {
    engine = null
  })
  const espeak = await engine
  const definition = espeak.voices.get(voice)
  if (definition === undefined) {
    throw new Error(`eSpeak NG has no voice ${voice}.`)
  }
  // Words in Latin letters within another language are read as English.
  await Promise.all([
    loadDictionary(espeak, dictionaryOf(definition)),
    loadDictionary(espeak, "en"),
  ])
  const { module } = espeak
  if (module.ccall("reader_language", "number", ["string"], [voice]) !== 0) {
    throw new Error(`eSpeak NG could not use the voice ${voice}.`)
  }
  const pointer = module.ccall(
    "reader_phonemes",
    "number",
    ["string", "number"],
    [text, TIED]
  )
  const clauses = module.UTF8ToString(pointer)
  // oxlint-disable-next-line no-underscore-dangle -- The name Emscripten gives it.
  module._free(pointer)
  return (
    clauses
      // The marks eSpeak NG leaves where it changes language, as "(en)".
      .replace(/\([^)]*\)/g, "")
      .split("\n")
      .map((clause) => clause.trim())
      .filter(Boolean)
      .join(" ")
  )
}
