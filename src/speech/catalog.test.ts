import { describe, expect, it } from "vitest"

import { DEFAULT_VOICE, findVoice, MODELS, voiceFor } from "./catalog"
import { LANGUAGES } from "./languages"

describe("the catalog", () => {
  it("names every voice once within its model, in languages Reader knows", () => {
    for (const model of MODELS) {
      const ids = model.voices.map((voice) => voice.id)
      const perLanguage = model.voices.flatMap((voice) =>
        voice.languages.map((language) => `${language}/${voice.id}`)
      )
      expect(new Set(perLanguage).size, model.id).toBe(perLanguage.length)
      expect(ids.length).toBeGreaterThan(0)
      for (const voice of model.voices) {
        for (const language of voice.languages) {
          expect(LANGUAGES[language], language).toBeDefined()
        }
      }
    }
    expect(findVoice(DEFAULT_VOICE)).not.toBeNull()
  })
})

describe("voiceFor", () => {
  const usual = { voice: DEFAULT_VOICE, byLanguage: {} }

  it("keeps the usual voice for a language it speaks", () => {
    expect(voiceFor(usual, "en")).toEqual({ ref: DEFAULT_VOICE, native: true })
  })

  it("takes a voice of the same model and sex for another language", () => {
    expect(voiceFor(usual, "es")).toEqual({
      ref: { model: "kokoro", voice: "ef_dora" },
      native: true,
    })
  })

  it("has the usual voice approximate a language its model lacks", () => {
    expect(voiceFor(usual, "uk")).toEqual({ ref: DEFAULT_VOICE, native: false })
  })

  it("prefers the voice chosen for the language", () => {
    const chosen = {
      ...usual,
      byLanguage: { uk: { model: "supertonic", voice: "M2" } as const },
    }
    expect(voiceFor(chosen, "uk")).toEqual({
      ref: { model: "supertonic", voice: "M2" },
      native: true,
    })
    expect(voiceFor(chosen, "en").ref).toEqual(DEFAULT_VOICE)
  })
})
