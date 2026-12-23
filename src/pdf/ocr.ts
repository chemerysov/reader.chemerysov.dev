import { sorted } from "@/lib/sorted"

// The steps between PP-OCR's two models and the words of a page: the lines
// of text in what the detection model marks, each cut out level for the
// recognition model, and that model's answer read as words with their places.

/** A line of text in a picture: a box, turned as the line runs. */
export type TextLine = {
  /** Its middle. */
  cx: number
  cy: number
  /** Its length along the line, and its height across it. */
  width: number
  height: number
  /** How far the line is turned, clockwise in radians. */
  angle: number
}

// A point the detection model is at least this sure of is part of a line,
// and a line as a whole must be this sure; the box found is then grown back
// to the size of the text, which the model marks smaller. Its own settings.
const MARKED = 0.2
const SURE = 0.45
const GROWN = 1.4
// Lines smaller than this, in the model's pixels, are specks.
const SMALLEST = 10

/**
 * The lines of text in the detection model's map of a picture, `width` by
 * `height`, from the top of the page down.
 */
export function linesIn(
  map: Float32Array,
  width: number,
  height: number
): TextLine[] {
  const labels = new Int32Array(width * height)
  const stack: number[] = []
  type Sums = {
    count: number
    sure: number
    x: number
    y: number
    xx: number
    yy: number
    xy: number
  }
  const sums: Sums[] = []
  // Each stretch of marked points that touch is one line.
  for (let start = 0; start < map.length; start++) {
    if (map[start]! <= MARKED || labels[start] !== 0) {
      continue
    }
    const label = sums.length + 1
    const sum: Sums = { count: 0, sure: 0, x: 0, y: 0, xx: 0, yy: 0, xy: 0 }
    sums.push(sum)
    labels[start] = label
    stack.push(start)
    while (stack.length > 0) {
      const at = stack.pop()!
      const x = at % width
      const y = (at - x) / width
      sum.count++
      sum.sure += map[at]!
      sum.x += x
      sum.y += y
      sum.xx += x * x
      sum.yy += y * y
      sum.xy += x * y
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) {
          continue
        }
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const next = ny * width + nx
          if (
            nx >= 0 &&
            nx < width &&
            labels[next] === 0 &&
            map[next]! > MARKED
          ) {
            labels[next] = label
            stack.push(next)
          }
        }
      }
    }
  }
  // Which way each runs, from how its points are spread.
  const turned = sums.map((sum) => {
    const cx = sum.x / sum.count
    const cy = sum.y / sum.count
    const xx = sum.xx / sum.count - cx * cx
    const yy = sum.yy / sum.count - cy * cy
    const xy = sum.xy / sum.count - cx * cy
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy)
    // A line of a page lies nearly level; a short one, a word or a number,
    // says too little of its own direction.
    const level = sum.count < 200 || Math.abs(angle) > 0.5 ? 0 : angle
    return { cx, cy, cos: Math.cos(level), sin: Math.sin(level), angle: level }
  })
  const extents = sums.map(() => ({
    left: Infinity,
    right: -Infinity,
    top: Infinity,
    bottom: -Infinity,
  }))
  for (let at = 0; at < labels.length; at++) {
    const label = labels[at]!
    if (label === 0) {
      continue
    }
    const { cx, cy, cos, sin } = turned[label - 1]!
    const x = (at % width) - cx
    const y = Math.floor(at / width) - cy
    const along = x * cos + y * sin
    const across = -x * sin + y * cos
    const extent = extents[label - 1]!
    extent.left = Math.min(extent.left, along)
    extent.right = Math.max(extent.right, along + 1)
    extent.top = Math.min(extent.top, across)
    extent.bottom = Math.max(extent.bottom, across + 1)
  }
  const lines: TextLine[] = []
  sums.forEach((sum, index) => {
    const extent = extents[index]!
    const length = extent.right - extent.left
    const tall = extent.bottom - extent.top
    if (
      sum.count < SMALLEST ||
      sum.sure / sum.count < SURE ||
      Math.min(length, tall) < 3
    ) {
      return
    }
    const { cx, cy, cos, sin, angle } = turned[index]!
    const grow = (length * tall * GROWN) / (2 * (length + tall))
    const along = (extent.left + extent.right) / 2
    const across = (extent.top + extent.bottom) / 2
    lines.push({
      cx: cx + along * cos - across * sin,
      cy: cy + along * sin + across * cos,
      width: length + grow * 2,
      height: tall + grow * 2,
      angle,
    })
  })
  return sorted(lines, (a, b) => a.cy - b.cy)
}

/** The recognition model reads lines this many pixels high. */
export const LINE_HEIGHT = 48
const WIDEST = 3200

/** How wide a line is when it is cut out for the recognition model. */
export function cutWidth(line: TextLine): number {
  return Math.max(
    16,
    Math.min(WIDEST, Math.round((line.width / line.height) * LINE_HEIGHT))
  )
}

/**
 * Cuts a line out of a picture, level, into a row of a batch for the
 * recognition model: blue, green and red planes, each from -1 to 1, the
 * batch `rowWidth` wide. `pixels` is the picture as a canvas gives it.
 */
export function cutOut(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  line: TextLine,
  into: Float32Array,
  row: number,
  rowWidth: number
) {
  const cut = cutWidth(line)
  const plane = LINE_HEIGHT * rowWidth
  const cos = Math.cos(line.angle)
  const sin = Math.sin(line.angle)
  for (let y = 0; y < LINE_HEIGHT; y++) {
    const across = ((y + 0.5) / LINE_HEIGHT - 0.5) * line.height
    for (let x = 0; x < cut; x++) {
      const along = ((x + 0.5) / cut - 0.5) * line.width
      const sx = line.cx + along * cos - across * sin - 0.5
      const sy = line.cy + along * sin + across * cos - 0.5
      // Between the four points around it.
      const x0 = Math.max(0, Math.min(width - 1, Math.floor(sx)))
      const y0 = Math.max(0, Math.min(height - 1, Math.floor(sy)))
      const x1 = Math.min(width - 1, x0 + 1)
      const y1 = Math.min(height - 1, y0 + 1)
      const fx = Math.max(0, Math.min(1, sx - x0))
      const fy = Math.max(0, Math.min(1, sy - y0))
      const a = (y0 * width + x0) * 4
      const b = (y0 * width + x1) * 4
      const c = (y1 * width + x0) * 4
      const d = (y1 * width + x1) * 4
      const at = row * 3 * plane + y * rowWidth + x
      for (let channel = 0; channel < 3; channel++) {
        const value =
          (pixels[a + channel]! * (1 - fx) + pixels[b + channel]! * fx) *
            (1 - fy) +
          (pixels[c + channel]! * (1 - fx) + pixels[d + channel]! * fx) * fy
        // Red is the canvas's first plane and the model's last.
        into[at + (2 - channel) * plane] = value / 127.5 - 1
      }
    }
  }
}

/** The letters a recognition model's answers stand for, from its settings. */
export function lettersOf(settings: string): string[] {
  const list = settings.slice(settings.indexOf("character_dict:"))
  const letters: string[] = []
  for (const line of list.split("\n").slice(1)) {
    if (!line.startsWith("  - ")) {
      break
    }
    const value = line.slice(4)
    letters.push(
      value.length >= 2 && value.startsWith("'") && value.endsWith("'")
        ? value.slice(1, -1).replaceAll("''", "'")
        : value.length >= 2 && value.startsWith('"') && value.endsWith('"')
          ? String(JSON.parse(value))
          : value
    )
  }
  return letters
}

export type ReadWord = {
  text: string
  /** Where it starts and ends along its line, as shares of the line cut. */
  from: number
  to: number
}

export type ReadLine = { words: ReadWord[]; sure: number }

/**
 * Reads a line from the recognition model's answer: for each of `steps`
 * slices across the row, how likely each of `classes` letters is. A letter
 * is read where the likeliest changes; none where it is the blank, the first
 * class. The last class is the space, which the settings do not list.
 * `share` is how much of the row the line itself fills.
 */
export function readLine(
  answer: Float32Array,
  row: number,
  steps: number,
  classes: number,
  letters: readonly string[],
  share: number
): ReadLine {
  const words: ReadWord[] = []
  let word: { text: string; from: number; to: number } | null = null
  let sure = 0
  let read = 0
  let last = 0
  const end = (step: number) => Math.min(1, step / steps / share)
  for (let step = 0; step < steps; step++) {
    const at = (row * steps + step) * classes
    let best = 0
    let most = answer[at]!
    for (let index = 1; index < classes; index++) {
      const value = answer[at + index]!
      if (value > most) {
        most = value
        best = index
      }
    }
    if (best !== 0 && best !== last) {
      sure += most
      read++
      const letter = best === classes - 1 ? " " : (letters[best - 1] ?? "")
      if (letter.trim() === "") {
        if (word !== null) {
          words.push(word)
          word = null
        }
      } else if (word === null) {
        word = { text: letter, from: end(step), to: end(step + 1) }
      } else {
        word.text += letter
        word.to = end(step + 1)
      }
    } else if (best !== 0 && word !== null) {
      // The same letter, still under way.
      word.to = end(step + 1)
    }
    last = best
  }
  if (word !== null) {
    words.push(word)
  }
  return { words, sure: read === 0 ? 0 : sure / read }
}
