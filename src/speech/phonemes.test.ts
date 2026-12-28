/// <reference types="node" />
import { readFile } from "node:fs/promises"

import { beforeAll, describe, expect, it } from "vitest"

import { setDataSource } from "./espeak/espeak"
import { normalizeEnglish, phonemize, runsOf } from "./phonemes"
import { encode } from "./tokens"

beforeAll(() => {
  setDataSource(
    async (file) =>
      new Uint8Array(await readFile(`./public/espeak-ng-data/${file}`))
  )
})

describe("normalizeEnglish", () => {
  it("puts figures the way they are said", () => {
    expect(normalizeEnglish("In 1998 it cost $12.50 at 3:05.")).toBe(
      "In 19 98 it cost 12 dollars and 50 cents at 3 oh 5."
    )
    expect(normalizeEnglish("1,250 people, 5280 feet, 2.5 times")).toBe(
      "1250 people, 5280 feet, 2 point 5 times"
    )
    expect(normalizeEnglish("pages 3-7")).toBe("pages 3 to 7")
  })

  it("spells out titles", () => {
    expect(normalizeEnglish("Dr. Okafor and Mr. Lee")).toBe(
      "Doctor Okafor and Mister Lee"
    )
  })
})

describe("runsOf", () => {
  it("cuts the text where its script changes", () => {
    expect(runsOf("He said Слава Україні twice", "en")).toEqual([
      { text: "He said ", language: "en" },
      { text: "Слава Україні ", language: "uk" },
      { text: "twice", language: "en" },
    ])
  })

  it("has Chinese read the Han of a Japanese text", () => {
    expect(runsOf("今日は天気", "ja").map((run) => run.language)).toEqual([
      "zh",
      "ja",
      "zh",
    ])
  })
})

const inEnglish = (text: string) => phonemize(text, "en")

const possessives = (mark: string) =>
  `The consumer${mark}s choice, the company${mark}s plan: don${mark}t.`

describe("phonemize", () => {
  // misaki, which the models were trained with, gives exactly this.
  it("writes English as the models were trained to hear it", async () => {
    expect(
      await phonemize(
        "Hello world, Dr. Smith paid $12.50 in 2024. How are you today?",
        "en"
      )
    ).toBe(
      "həlˈO wˈɜɹld, dˈɑktəɹ smˈɪθ pˈAd twˈɛlv dˈɑləɹz ænd fˈɪfti sˈɛnts ɪn twˈɛnti twˈɛnti fˈɔɹ. hˌW ɑɹ ju tədˈA?"
    )
  })

  // eSpeak NG's dictionary runs some of these together, as "thuttit is".
  it("says small words one by one, as misaki does", async () => {
    expect(await inEnglish("provided that it is accompanied")).toBe(
      "pɹəvˈIdəd ðæt ɪt ɪz əkˈʌmpənid."
    )
    expect(await inEnglish("that it was, and in which it would have")).toBe(
      "ðæt ɪt wʌz, ænd ɪn wˌɪʧ ɪt wʊd hˈæv."
    )
    expect(await inEnglish("It has been read to me")).toBe(
      "ˌɪt hæz bˌɪn ɹˈɛd tə mˌi."
    )
    for (const text of [
      "It does not matter for a moment at a time of the day.",
      "He could have been there, and she would not have it.",
      "There is no one in a row with the others on the list.",
    ]) {
      // oxlint-disable-next-line no-await-in-loop -- eSpeak NG speaks one language at a time.
      expect((await inEnglish(text)).split(" "), text).toHaveLength(
        text.split(" ").length
      )
    }
  })

  // Without its stress the voices pass over "I". misaki gives these stresses.
  it("gives small words the stress the models learnt", async () => {
    expect(await inEnglish("I know that I am, and I’m sure I’ve been.")).toBe(
      "ˌI nˈO ðæt ˌI ˈæm, ænd ˌIm ʃˈʊɹ ˌIv bˌɪn."
    )
    expect(await inEnglish("And I ask what it is, “When?” It was so.")).toBe(
      "ˌænd ˌI ˈæsk wˌʌt ɪt ˈɪz, “wˌɛn?” ˌɪt wʌz sˈO."
    )
    expect(await inEnglish("The end. A man. In time. To go.")).toBe(
      "ði ˈɛnd. ə mˈæn. ɪn tˈIm. tə ɡˈO."
    )
    expect(await inEnglish("my eye")).toBe("mI ˈI.")
    expect(await phonemize("And what I do", "en", true)).toMatch(
      /^ˌand wˌɒt ˌI /
    )
  })

  it("tells the article from the letter", async () => {
    expect(await phonemize("with a … work", "en")).toBe("wɪð ə… wˈɜɹk.")
    expect(await phonemize('It is a "fair" deal, a (small) part', "en")).toBe(
      'ˌɪt ɪz ə "fˈɛɹ" dˈil, ə (smˈɔl) pˈɑɹt.'
    )
    expect(await phonemize("Choose option a, or (a) below.", "en")).toContain(
      "ˈɑpʃən ˈA, ɔɹ (ˈA)"
    )
  })

  // Without a mark at the end the voices swallow the last word.
  it("closes what ends without a mark", async () => {
    expect(await inEnglish("Crito")).toBe("kɹˈITO.")
    expect(await inEnglish("Crito ")).toBe(await inEnglish("Crito."))
    expect(await phonemize("by Crito", "en", false, true)).toMatch(/O,$/)
    for (const closed of ["Why?", "So:", "(Crito)", "“Crito”", "Well…"]) {
      // oxlint-disable-next-line no-await-in-loop -- eSpeak NG speaks one language at a time.
      expect(await inEnglish(closed), closed).not.toMatch(/\.$/)
    }
    expect(await inEnglish("* * *")).toBe("")
  })

  // The sounds are misaki's, or those of tools/espeak/names.txt.
  it("says names as they are said", async () => {
    expect(await inEnglish("Plato, Cicero, Rousseau, Goethe, Iago.")).toBe(
      "plˈATO, sˈɪsəɹˌO, ɹusˈO, ɡˈɜɹTə, iˈɑɡO."
    )
    expect(await inEnglish("Plato's Himalayas")).toBe("plˈATOz hˌɪməlˈAəz.")
    expect(await phonemize("Socrates and Oxford", "en", true)).toBe(
      "sˈɒkɹətˌiːz and ˈɒksfəd."
    )
    // At the start of a sentence, the common word.
    expect(await inEnglish("Reading is nice.")).toMatch(/^ɹˈidɪŋ /)
  })

  it("says nothing of the dot of an item", async () => {
    const plain = await phonemize("Kept the boats.", "en")
    for (const dot of ["•", "●", "▪", "■", "▫", "▶", "✔", "○", "◦"]) {
      // oxlint-disable-next-line no-await-in-loop -- eSpeak NG says one thing at a time.
      const said = await phonemize(`${dot} Kept the boats.`, "en")
      expect(said.trim(), dot).toBe(plain)
    }
  })

  it("knows an apostrophe however it is written", async () => {
    const said = await phonemize(possessives("'"), "en")
    expect(said).toBe("ðə kənsˈuməɹz ʧˈYs, ðə kˈʌmpəniz plˈæn: dˈOnt.")
    for (const mark of "’‘ʼʹʻʽˈ′´`＇‛ꞌ՚\u0092") {
      // oxlint-disable-next-line no-await-in-loop -- eSpeak NG speaks one language at a time.
      expect(await phonemize(possessives(mark), "en"), mark).toBe(said)
    }
    expect(await phonemize(possessives("\u200B’"), "en")).toBe(said)
    expect(
      await phonemize("The company ’s plan, the company’ s plan", "en")
    ).toBe("ðə kˈʌmpəniz plˈæn, ðə kˈʌmpəniz plˈæn.")
    expect(await phonemize("lʼhomme, dʼabord", "fr")).toBe(
      await phonemize("l'homme, d'abord", "fr")
    )
  })

  it("writes British English with its own sounds", async () => {
    expect(await phonemize("Hello there.", "en", true)).toBe("həlˈQ ðˈɛː.")
  })

  it("says a stretch in another script by its own language", async () => {
    const said = await phonemize("He said Привіт to us.", "en")
    expect(said).toContain("prɪβˈiːt")
    expect(said).not.toContain("lˌɛTəɹ")
  })

  it("gives every language sounds the models know", async () => {
    for (const [text, language] of [
      ["Читання вголос допомагає розуміти тексти.", "uk"],
      ["Lautes Lesen hilft, Texte zu verstehen.", "de"],
      ["La lecture à voix haute aide à comprendre.", "fr"],
      ["大声朗读有助于理解文章。", "zh"],
      ["안녕하세요, 세계.", "ko"],
      ["مرحبا بالعالم", "ar"],
    ] as const) {
      // oxlint-disable-next-line no-await-in-loop -- eSpeak NG speaks one language at a time.
      const said = await phonemize(text, language)
      const known = encode(said, "kitten").length
      // Nearly every symbol is one the models have a sound for.
      expect(known / Array.from(said).length, language).toBeGreaterThan(0.9)
      expect(known, language).toBeGreaterThan(10)
    }
  })
})
