import { describe, expect, it } from "vitest"

import { isWord, sentenceAt, sentencesOfLine, wholeWords } from "./segments"

const text = "First one here.  Second, with a pause.\n\nThird line"

describe("sentenceAt", () => {
  it("finds the sentence around an offset, without the space after it", () => {
    expect(sentenceAt(text, 3)).toEqual({ start: 0, end: 15 })
    expect(sentenceAt(text, 20)).toEqual({ start: 17, end: 38 })
    expect(sentenceAt(text, text.length - 1)).toEqual({ start: 40, end: 50 })
  })

  it("finds nothing in the space between sentences", () => {
    expect(sentenceAt(text, 15)).toBeNull()
    expect(sentenceAt(text, 39)).toBeNull()
  })
})

describe("wholeWords", () => {
  it("widens a selection to the words it touches", () => {
    // "ne her" inside "First one here."
    expect(wholeWords(text, 7, 13)).toEqual({ start: 6, end: 15 })
    // "cond, wi"
    expect(wholeWords(text, 19, 27)).toEqual({ start: 17, end: 29 })
  })

  it("finds no words in a selection of space and punctuation", () => {
    expect(wholeWords(text, 14, 17)).toBeNull()
  })
})

const sentences = (line: string) =>
  sentencesOfLine(line).map(({ start, end }) => line.slice(start, end))

describe("sentencesOfLine", () => {
  it("does not end a sentence at a title, an initial or an abbreviation", () => {
    expect(
      sentences(
        "Dr. Smith met J. R. R. Tolkien in the U.S. last year. He was glad."
      )
    ).toEqual([
      "Dr. Smith met J. R. R. Tolkien in the U.S. last year.",
      "He was glad.",
    ])
    expect(sentences("See Fig. 2 and No. 5. Then stop.")).toEqual([
      "See Fig. 2 and No. 5.",
      "Then stop.",
    ])
  })

  it("keeps a web address and what follows a quotation whole", () => {
    expect(sentences("Visit https://example.com/a.b?c=d. Then go.")).toEqual([
      "Visit https://example.com/a.b?c=d.",
      "Then go.",
    ])
    expect(sentences('He said "Stop!" and left.')).toEqual([
      'He said "Stop!" and left.',
    ])
  })

  it("ends sentences in other scripts", () => {
    expect(sentences("你好，世界。今天天气很好！")).toEqual([
      "你好，世界。",
      "今天天气很好！",
    ])
    expect(sentences("Привіт. Як справи? Це т. зв. приклад.")).toEqual([
      "Привіт.",
      "Як справи?",
      "Це т. зв. приклад.",
    ])
  })
})

describe("isWord", () => {
  // As Safari 26.5 cuts "in 1930, $12.50".
  it("counts a figure as a word where the browser does not", () => {
    const words = ["in", " ", "1930", ",", " ", "$", "12.50"].filter(
      (segment) =>
        isWord({ segment, index: 0, input: "", isWordLike: segment === "in" })
    )
    expect(words).toEqual(["in", "1930", "12.50"])
  })
})
