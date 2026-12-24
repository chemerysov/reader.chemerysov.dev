// Subtitles, SRT and WebVTT: the words without their times.

import type { Block } from "./markdown"
import { Inline } from "./markdown"
import type { Read } from "./sections"

const TIMES =
  /^((?:\d+:)?\d\d:\d\d[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d\d:\d\d[.,]\d{1,3})/

function seconds(time: string): number {
  return time
    .replace(",", ".")
    .split(":")
    .reduce((sum, part) => sum * 60 + Number(part), 0)
}

/** Whether a file that is text opens as subtitles do. */
export function isSubtitles(start: string): boolean {
  return /^(?:WEBVTT|\d+\s*\n(?:\d+:)?\d\d:\d\d[.,]\d{1,3}\s*-->)/.test(
    start.trimStart()
  )
}

export function readSubtitles(text: string): Read {
  const blocks: Block[] = []
  let held: string[] = []
  let last = ""
  let ended = 0
  const end = () => {
    const inline = new Inline()
    inline.add(held.join(" "))
    if (!inline.empty) {
      blocks.push({ kind: "paragraph", text: inline.write() })
    }
    held = []
  }
  for (const cue of text.split(/\n[ \t]*\n/)) {
    const lines = cue.split("\n")
    const at = lines.findIndex((line) => TIMES.test(line))
    if (at === -1) {
      continue
    }
    const [, from, to] = TIMES.exec(lines[at]!)!
    // A silence between two lines starts a paragraph.
    if (seconds(from!) - ended > 2.5 && held.join(" ").length > 200) {
      end()
    }
    ended = seconds(to!)
    for (const line of lines.slice(at + 1)) {
      const words = line
        .replace(/<[^>]*>|\{\\[^}]*\}/g, "")
        .replace(/^-\s+/, "")
        .trim()
      // Captions that scroll repeat their last line.
      if (words !== "" && words !== last) {
        held.push(words)
        last = words
      }
    }
  }
  end()
  return {
    title: null,
    author: null,
    language: null,
    units: [{ title: null, depth: 0, blocks }],
  }
}
