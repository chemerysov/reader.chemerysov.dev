// eSpeak NG's English dictionary says some two hundred phrases of small words
// as one word, "that it" as "thuttit". The voices were trained with each word
// said by itself, and their words are timed one by one, so these entries are
// given the sounds of their words set apart. What an entry says of the words
// after it, as "has been" does of "read", stays.
//   node tools/espeak/apart.mjs <en_list>     rewrites the file in place
import { readFile, writeFile } from "node:fs/promises"

// In eSpeak NG's own letters for sounds: % is without stress, a comma is a
// weaker one, an apostrophe a full one, and || sets words apart.
const WORDS = {
  a: "%a#",
  am: "%am",
  an: "%a#n",
  and: "%and",
  are: "%A@",
  as: "%az",
  at: "%at",
  be: "%bi:",
  been: ",bIn",
  "can't": "kA:nt",
  could: "%kUd",
  "couldn't": "kUd@-nt",
  did: "%dId",
  do: "%du:",
  does: "%dVz",
  far: "f'A@",
  few: "fj'u:",
  for: "%fO@",
  fro: "fr'oU",
  from: "%frVm",
  had: "%had",
  has: "%haz",
  have: "%hav",
  "he's": "%hi:z",
  i: "%aI",
  "i've": "%aIv",
  in: "%In",
  is: "%Iz",
  it: "%It",
  "it's": "%Its",
  many: "m'Eni",
  may: "%meI",
  might: "%maIt",
  more: "m'o@",
  must: "%mVst",
  "mustn't": "mVs@-nt",
  no: "n,oU",
  not: "n,0t",
  of: "%02v",
  on: "%O2n",
  once: "w'02ns",
  one: "w,02n",
  out: ",aUt",
  row: "r'oU",
  shall: "S,al",
  "she's": "%Si:z",
  should: "%SUd",
  "shouldn't": "SUd@-nt",
  some: "%sVm",
  than: "%Dan",
  that: "%Dat",
  "that's": "%Dats",
  the: "%D@2",
  them: "%DEm",
  there: "%De@",
  "they've": "%DeIv",
  this: "%DIs",
  to: "%t@5",
  was: "%wVz",
  we: "%wi:",
  "we've": "%wi:v",
  were: "%w3:",
  which: "w,ItS",
  while: "w'aIl",
  will: "w'Il",
  with: "%wID",
  "won't": "woUnt",
  would: "%wUd",
  "wouldn't": "wUd@-nt",
  "you've": "%ju:v",
}
// Ending a clause, the last word is said in full.
const full = (sounds) => sounds.replace(/^[%,]/, "'")

const file = process.argv[2]
const lines = (await readFile(file, "utf8")).split("\n")
let changed = 0
const written = lines.flatMap((line) => {
  // A condition, as ?3 for American English, the words, their sounds, if it
  // gives any, and the rest.
  const entry = /^((?:\?!?\d+\s+)?)\(([^)]+)\)(\s*)((?:[^\s$]\S*)?)(.*)$/.exec(
    line
  )
  if (entry === null) {
    return line
  }
  const [, condition, phrase, space, sounds, rest] = entry
  const words = phrase.toLowerCase().split(" ")
  // The noun, which is taken for "has been" as well.
  if (phrase === "has-been") {
    changed++
    return []
  }
  if (
    sounds.split("||").length >= words.length ||
    words.some((word) => WORDS[word] === undefined)
  ) {
    return line
  }
  changed++
  const said = words.map((word) =>
    word === "can't" && condition.startsWith("?3") ? "kant" : WORDS[word]
  )
  if (rest.includes("$atend")) {
    said.push(full(said.pop()))
  }
  return `${condition}(${phrase})${space}${said.join("||")}${sounds === "" ? "\t" : ""}${rest}`
})
await writeFile(file, written.join("\n"))
console.log(`${changed} phrases set apart`)
