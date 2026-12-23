import { describe, expect, it } from "vitest"

import { sorted } from "@/lib/sorted"

import { cutOut, lettersOf, LINE_HEIGHT, linesIn, readLine } from "./ocr"
import { readingOrder, regionsOf } from "./regions"
import { evenly, wordsOf } from "./words"

const run = (str: string, x: number, y: number, width: number) => ({
  str,
  dir: "ltr",
  transform: [10, 0, 0, 10, x, y],
  width,
  height: 10,
  fontName: "f1",
})

const inOrder = (a: number, b: number) => (a < b ? 5 : -5)

describe("words from the runs of a file", () => {
  const style = {
    ascent: 0.9,
    descent: -0.2,
    vertical: false,
    fontFamily: "serif",
  }
  // A page 800 high: the file counts up from the bottom, the page down.
  const toPage = [1, 0, 0, -1, 0, 800]
  it("cuts a run into its words, each placed by the letters before it", () => {
    const words = wordsOf(
      [run("two words", 100, 700, 90)],
      { f1: style },
      toPage,
      evenly
    )
    expect(words.map((word) => word.text)).toEqual(["two", "words"])
    expect(words[0]).toMatchObject({ x: 100, y: 91, w: 30, size: 10 })
    expect(words[1]?.x).toBeCloseTo(140)
    expect(words[1]?.w).toBeCloseTo(50)
  })

  it("joins a word written in two runs, and drops one drawn twice", () => {
    const words = wordsOf(
      [
        run("hyp", 100, 700, 15),
        run("hen", 115.2, 700, 15),
        run("bold", 200, 700, 20),
        run("bold", 200.3, 700, 20),
      ],
      { f1: style },
      toPage
    )
    expect(words.map((word) => word.text)).toEqual(["hyphen", "bold"])
    expect(words[0]?.w).toBeCloseTo(30.2)
  })

  it("leaves out text turned on its side", () => {
    const turned = {
      ...run("up the margin", 20, 300, 60),
      transform: [0, 10, -10, 0, 20, 300],
    }
    expect(wordsOf([turned], { f1: style }, toPage)).toEqual([])
  })
})

describe("the layout model's answer", () => {
  it("orders regions by what comes before what", () => {
    // Three regions, the model saying 2 comes before 0 before 1.
    const rank = [1, 2, 0]
    expect(
      readingOrder(
        3,
        (a, b) => (rank[a]! < rank[b]! ? 5 : -5),
        () => -1
      )
    ).toEqual([2, 0, 1])
  })

  it("keeps a region right after the one it surely follows", () => {
    // By the count alone 0, 1, 2, 3; but 2 follows 0 directly, as the next
    // paragraph of a column does.
    expect(
      readingOrder(4, inOrder, (a, b) => (a === 0 && b === 2 ? 9 : -9))
    ).toEqual([0, 2, 1, 3])
  })

  it("is not caught by followers that go round in a ring", () => {
    const order = readingOrder(
      3,
      (a, b) => (a < b ? 1 : -1),
      () => 1
    )
    expect(sorted(order, (a, b) => a - b)).toEqual([0, 1, 2])
  })

  it("reads the regions it is sure of, in order, as shares of the page", () => {
    const boxes = new Float32Array(300 * 10)
    // A text low on the page, a title above it, and one it is not sure of.
    boxes.set([22, 0.9, 80, 400, 720, 400, 720, 600, 80, 600], 0)
    boxes.set([6, 0.95, 80, 80, 720, 80, 720, 120, 80, 120], 10)
    boxes.set([22, 0.2, 0, 0, 10, 0, 10, 10, 0, 10], 20)
    const queries = new BigInt64Array(300)
    queries[0] = 7n
    queries[1] = 3n
    const before = new Float32Array(300 * 300)
    before[3 * 300 + 7] = 4
    before[7 * 300 + 3] = -4
    const regions = regionsOf({
      boxes,
      queries,
      before,
      next: new Float32Array(300 * 300).fill(-1),
    })
    expect(regions.map((region) => region.kind)).toEqual(["doc_title", "text"])
    expect(regions[1]).toMatchObject({ x: 0.1, y: 0.5, w: 0.8, h: 0.25 })
  })
})

describe("text recognition", () => {
  it("finds the lines the detection model marks", () => {
    const width = 200
    const height = 100
    const map = new Float32Array(width * height)
    const mark = (top: number, bottom: number, left: number, right: number) => {
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          map[y * width + x] = 0.9
        }
      }
    }
    mark(60, 68, 20, 180)
    mark(20, 28, 20, 120)
    // A speck, which is no line.
    mark(90, 92, 5, 7)
    const lines = linesIn(map, width, height)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({ cx: 70, cy: 24, angle: 0 })
    // Grown back from what the model marks to the size of the text.
    expect(lines[0]!.width).toBeGreaterThan(100)
    expect(lines[0]!.height).toBeGreaterThan(8)
    expect(lines[1]).toMatchObject({ cx: 100, cy: 64 })
  })

  it("cuts a line out for the recognition model", () => {
    // A picture white on its left half and black on its right.
    const width = 40
    const height = 20
    const pixels = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < width * height; i++) {
      pixels.fill(i % width < 20 ? 255 : 0, i * 4, i * 4 + 3)
    }
    const line = { cx: 20, cy: 10, width: 40, height: 10, angle: 0 }
    const rowWidth = 192
    const into = new Float32Array(3 * LINE_HEIGHT * rowWidth)
    cutOut(pixels, width, height, line, into, 0, rowWidth)
    expect(into[24 * rowWidth + 10]).toBeCloseTo(1)
    expect(into[24 * rowWidth + 180]).toBeCloseTo(-1)
  })

  it("reads the letters of a model from its settings", () => {
    expect(
      lettersOf(
        [
          "PostProcess:",
          "  name: CTCLabelDecode",
          "  character_dict:",
          "  - '!'",
          "  - ''''",
          "  - a",
          "  - \u3000",
          "Other: 1",
        ].join("\n")
      )
    ).toEqual(["!", "'", "a", "\u3000"])
  })

  it("reads words, and where they are, from the model's answer", () => {
    const letters = ["a", "b"]
    // The blank, a, b and the space; ten slices across the row.
    const classes = 4
    const said = [1, 1, 0, 2, 0, 3, 0, 2, 2, 0]
    const answer = new Float32Array(said.length * classes)
    said.forEach((letter, step) => {
      answer[step * classes + letter] = 0.9
    })
    const line = readLine(answer, 0, said.length, classes, letters, 1)
    expect(line.words.map((word) => word.text)).toEqual(["ab", "b"])
    expect(line.sure).toBeCloseTo(0.9)
    expect(line.words[0]).toMatchObject({ from: 0, to: 0.4 })
    expect(line.words[1]).toMatchObject({ from: 0.7, to: 0.9 })
  })
})
