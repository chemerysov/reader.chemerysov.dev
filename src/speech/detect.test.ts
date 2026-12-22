import { describe, expect, it } from "vitest"

import { detectLanguage, languageOfSentence } from "./detect"

describe("detectLanguage", () => {
  it("tells languages that have a script to themselves", () => {
    expect(detectLanguage("你好，世界。今天天气很好。")).toBe("zh")
    expect(detectLanguage("こんにちは、世界。今日は天気がいいですね。")).toBe(
      "ja"
    )
    expect(detectLanguage("안녕하세요, 세계.")).toBe("ko")
    expect(detectLanguage("Γεια σου κόσμε")).toBe("el")
    expect(detectLanguage("שלום עולם")).toBe("he")
  })

  it("tells languages that share Cyrillic, even from a few words", () => {
    expect(detectLanguage("Привіт, як справи?")).toBe("uk")
    expect(detectLanguage("Привет, как дела? Это хорошо.")).toBe("ru")
    expect(
      detectLanguage(
        "Здравейте, как сте днес? Надявам се, че всичко при вас е наред и че денят ви е хубав."
      )
    ).toBe("bg")
  })

  it("tells languages that share Latin from a sentence or two", () => {
    expect(
      detectLanguage(
        "Reading aloud is older than reading in silence, and most of history was read that way."
      )
    ).toBe("en")
    expect(
      detectLanguage(
        "Lautes Lesen hilft, lange und schwierige Texte besser zu verstehen, sagen viele Leser."
      )
    ).toBe("de")
    expect(
      detectLanguage(
        "La lectura en voz alta ayuda a comprender mejor los textos largos y difíciles."
      )
    ).toBe("es")
  })

  it("takes a text too short to tell, or with no letters, as English", () => {
    expect(detectLanguage("OK")).toBe("en")
    expect(detectLanguage("1234 5678")).toBe("en")
  })
})

describe("languageOfSentence", () => {
  it("keeps the text's language for a sentence in its script", () => {
    expect(languageOfSentence("Bonjour.", "en")).toBe("en")
    expect(languageOfSentence("Добре.", "uk")).toBe("uk")
  })

  it("tells a sentence in another script by that script", () => {
    expect(languageOfSentence("Слава Україні!", "en")).toBe("uk")
    expect(languageOfSentence("Hello there.", "uk")).toBe("en")
    expect(languageOfSentence("東京", "ja")).toBe("ja")
  })
})
