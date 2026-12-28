// eSpeak NG guesses at most names, and says "Plato" as "Plahto" and "Rousseau"
// as "Rowso". The names in misaki's dictionary, which Kokoro was taught with,
// and those in ./names.txt are written as entries of its own dictionary.
//   node tools/espeak/names.mjs <en_extra>     writes the file
import { readFile, writeFile } from "node:fs/promises"

// misaki (Apache-2.0, github.com/hexgrad/misaki) at a fixed revision.
const MISAKI =
  "https://raw.githubusercontent.com/hexgrad/misaki/e820629b96334db28227df37f280e4836d46fadb/misaki/data"

// Its letters in eSpeak NG's, the longest first. A vowel before an "r" that is
// not followed by another vowel is one sound with it, which British English
// says without the "r".
const LETTERS = {
  ɑɹ: "A@",
  ɔɹ: "O@",
  ɜɹ: "3:",
  əɹ: "3",
  ɛɹ: "e@",
  ɪɹ: "i@3",
  ʊɹ: "U@",
  ɑː: "A:",
  ɔː: "O:",
  ɜː: "3:",
  əː: "3:",
  iː: "i:",
  uː: "u:",
  ɛː: "e@",
  ᵊl: "@L",
  ᵊ: "@",
  A: "eI",
  I: "aI",
  O: "oU",
  Q: "oU",
  W: "aU",
  Y: "OI",
  a: "a",
  æ: "a",
  ɑ: "A:",
  ɒ: "0",
  ɔ: "O:",
  ɜ: "3:",
  ə: "@",
  ɛ: "E",
  i: "i",
  ɪ: "I",
  u: "u:",
  ʊ: "U",
  ʌ: "V",
  ᵻ: "I2",
  ɡ: "g",
  ɹ: "r",
  ɾ: "t",
  ʃ: "S",
  ʒ: "Z",
  ʧ: "tS",
  ʤ: "dZ",
  θ: "T",
  ð: "D",
  ŋ: "N",
  ʔ: "t",
  j: "j",
  ˈ: "'",
  ˌ: ",",
}
const RHOTIC = /^[ɑɔɜəɛɪʊ]ɹ/
const VOWEL = /^[ˈˌ]?[AIOQWYaiuæɑɒɔəɛɜɪʊʌᵊᵻ]/

function written(sounds) {
  let result = ""
  for (let at = 0; at < sounds.length;) {
    const rest = sounds.slice(at)
    const letter = Object.keys(LETTERS).find(
      (each) =>
        rest.startsWith(each) &&
        !(RHOTIC.test(each) && VOWEL.test(rest.slice(2)))
    )
    // Two vowels in a row are kept apart, or some would be read as one.
    if (at > 0 && VOWEL.test(sounds[at - 1]) && VOWEL.test(rest[0])) {
      result += "|"
    }
    result += letter === undefined ? rest[0] : LETTERS[letter]
    at += letter?.length ?? 1
  }
  return result
}

const load = async (name) => (await fetch(`${MISAKI}/${name}_gold.json`)).json()

// Only written with a capital, and without an ending other than "s".
const FLAGS = "$capital $onlys"

// A word that is also a common one, as "Reading" and "Nice", is left out: at
// the start of a sentence it is the common one. So is "Tim", of which "Times"
// would be taken for the plural.
const common = new Set(
  (await readFile("/usr/share/dict/words", "utf8"))
    .split("\n")
    .filter((word) => /^[a-z]+$/.test(word))
)

const isCommon = (word) => common.has(word) || common.has(`${word}e`)

const own = (await readFile(new URL("./names.txt", import.meta.url), "utf8"))
  .split("\n")
  .filter((line) => line !== "" && !line.startsWith("#"))
  .map((line) => line.split(" "))
const known = new Set(own.map(([name]) => name))

const lines = own.map(
  ([name, sounds]) => `${name.toLowerCase()}\t${written(sounds)}\t${FLAGS}`
)
// eSpeak NG's third condition is American English.
for (const [name, condition] of [
  ["us", "?3"],
  ["gb", "?!3"],
]) {
  for (const [word, sounds] of Object.entries(await load(name))) {
    const said = typeof sounds === "string" ? sounds : sounds.DEFAULT
    if (
      /^[A-Z][a-z]*[aeiouy][a-z]*$/.test(word) &&
      word.length > 2 &&
      !known.has(word) &&
      !isCommon(word.toLowerCase())
    ) {
      lines.push(
        `${condition} ${word.toLowerCase()}\t${written(said)}\t${FLAGS}`
      )
    }
  }
}
await writeFile(process.argv[2], `${lines.join("\n")}\n`)
console.log(`${lines.length} names written`)
