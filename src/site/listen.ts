// Plays the recording of the landing page, made beforehand with Kokoro's
// voice Heart (`tools/narrate.mjs`), and lights up the sentence and the word
// being heard, as the app does for a text it reads. The page is complete
// without this script, which then leaves its button hidden.

import { stretch } from "@/speech/stretch"

import narration from "./narration.json"

const RECORDING = "/narration/landing.mp3"
const SPEEDS = [1, 1.25, 1.5, 2]
// The header above, and the bar below, cover this much of the window.
const COVERED = { top: 72, bottom: 96 }

type Sentence = (typeof narration.sentences)[number]

const pieces = [...document.querySelectorAll<HTMLElement>("[data-narrated]")]
const start = document.querySelector<HTMLButtonElement>("[data-listen]")
const bar = document.querySelector<HTMLElement>("[data-listening]")
const toggle = bar?.querySelector<HTMLButtonElement>("[data-listen-toggle]")
const faster = bar?.querySelector<HTMLButtonElement>("[data-listen-speed]")
const end = bar?.querySelector<HTMLButtonElement>("[data-listen-stop]")

// The recording reads the page as it was when it was made; a page whose text
// has changed since is not read.
const current =
  pieces.length === narration.pieces.length &&
  pieces.every((piece, i) => piece.textContent === narration.pieces[i])
document.documentElement.dataset["narration"] = current ? "current" : "stale"

let context: AudioContext | null = null
let samples: Float32Array<ArrayBuffer> | null = null
let source: AudioBufferSourceNode | null = null
// Ends the wait for the audio now playing to finish, when it is replaced.
let ending = new AbortController()
let speed = 1
/** Where in the recording the audio now playing began, in seconds. */
let offset = 0
/** When it began, on the audio clock. */
let began = 0
let latency = 0
let frame = 0
let active = false
let paused = false
// The page keeps what is read in sight until the reader scrolls by hand.
let following = true
let sentence: Sentence | null = null
let word: number[] | null = null

const marks =
  typeof Highlight === "undefined"
    ? null
    : { sentence: new Highlight(), word: new Highlight() }
if (marks !== null) {
  CSS.highlights.set("reader-sentence", marks.sentence)
  CSS.highlights.set("reader-word", marks.word)
}

/** The stretch of a piece's text from `from` to `to`, on the page. */
function rangeOf(piece: HTMLElement, from: number, to: number): Range | null {
  const walker = document.createTreeWalker(piece, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let at = 0
  let open = false
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0
    if (!open && from < at + length) {
      range.setStart(node, from - at)
      open = true
    }
    if (open && to <= at + length) {
      range.setEnd(node, to - at)
      return range
    }
    at += length
  }
  return null
}

function mark(which: "sentence" | "word", range: Range | null) {
  const highlight = marks?.[which]
  if (highlight !== undefined) {
    highlight.clear()
    if (range !== null) {
      highlight.add(range)
    }
  }
}

/** The last of `list` that has begun by `time`, if any has. */
function lastBegun<T>(
  list: readonly T[],
  time: number,
  from: (each: T) => number
) {
  let found: T | null = null
  for (const each of list) {
    if (from(each) > time) {
      break
    }
    found = each
  }
  return found
}

/** How far into the recording the audio handed to the browser has come. */
function played(): number {
  return context === null
    ? 0
    : offset + Math.max(0, context.currentTime - began) * speed
}

function follow() {
  if (context === null) {
    return
  }
  // The audio clock runs ahead of the speaker by the time audio takes to get
  // out; a browser reports none for a moment after a pause.
  if (context.outputLatency > 0) {
    latency = context.outputLatency
  }
  const heard =
    offset +
    Math.max(0, context.currentTime - began - latency - context.baseLatency) *
      speed
  const now =
    lastBegun(narration.sentences, heard, (each) => each.from) ??
    narration.sentences[0] ??
    null
  if (now !== sentence) {
    sentence = now
    word = null
    const piece = now === null ? undefined : pieces[now.piece]
    mark(
      "sentence",
      now !== null && piece !== undefined
        ? rangeOf(piece, now.start, now.end)
        : null
    )
    mark("word", null)
    if (piece !== undefined && following) {
      const { top, bottom } = piece.getBoundingClientRect()
      if (top < COVERED.top || bottom > innerHeight - COVERED.bottom) {
        piece.scrollIntoView({
          block: "center",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
        })
      }
    }
  }
  const spoken =
    now === null ? null : lastBegun(now.words, heard, (each) => each[2] ?? 0)
  if (spoken !== word) {
    word = spoken
    const piece = now === null ? undefined : pieces[now.piece]
    mark(
      "word",
      spoken !== null && piece !== undefined
        ? rangeOf(piece, spoken[0] ?? 0, spoken[1] ?? 0)
        : null
    )
  }
  frame = requestAnimationFrame(follow)
}

/** Stops the audio now playing, without that counting as its end. */
function silence() {
  ending.abort()
  ending = new AbortController()
  source?.stop()
  source = null
}

/** Plays from `from` seconds into the recording, at the speed now set. */
function play(from: number) {
  if (context === null || samples === null) {
    return
  }
  silence()
  const rate = context.sampleRate
  const data = stretch(samples.subarray(Math.round(from * rate)), speed, rate)
  const buffer = context.createBuffer(1, Math.max(1, data.length), rate)
  buffer.copyToChannel(data, 0)
  source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.addEventListener("ended", stop, { signal: ending.signal })
  source.start()
  offset = from
  began = context.currentTime
}

function show() {
  if (bar !== null && toggle !== null && toggle !== undefined) {
    bar.hidden = !active
    toggle.toggleAttribute("data-paused", paused)
  }
}

function stop() {
  silence()
  cancelAnimationFrame(frame)
  active = false
  paused = false
  sentence = null
  word = null
  mark("sentence", null)
  mark("word", null)
  void context?.suspend()
  show()
}

async function listen() {
  if (start === null) {
    return
  }
  // Made while the press is handled, which browsers ask of audio.
  context ??= new AudioContext()
  void context.resume()
  // On an iPhone it then plays with the silent switch on, as a podcast does.
  if ("audioSession" in navigator) {
    const session: unknown = navigator.audioSession
    if (typeof session === "object" && session !== null && "type" in session) {
      session.type = "playback"
    }
  }
  if (samples === null) {
    start.toggleAttribute("data-loading", true)
    try {
      const file = await fetch(RECORDING)
      if (!file.ok) {
        throw new Error(String(file.status))
      }
      const decoded = await context.decodeAudioData(await file.arrayBuffer())
      samples = decoded.getChannelData(0).slice()
    } catch {
      // The page is as it was; the button can be pressed again.
      return
    } finally {
      start.toggleAttribute("data-loading", false)
    }
  }
  active = true
  paused = false
  following = true
  play(0)
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(follow)
  show()
}

function pause() {
  if (!active || context === null) {
    return
  }
  paused = !paused
  if (paused) {
    void context.suspend()
  } else {
    following = true
    void context.resume()
  }
  show()
}

if (
  current &&
  start !== null &&
  bar !== null &&
  typeof AudioContext !== "undefined"
) {
  start.hidden = false
  start.addEventListener("click", () => void listen())
  toggle?.addEventListener("click", pause)
  end?.addEventListener("click", stop)
  faster?.addEventListener("click", () => {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1
    faster.textContent = `${speed}×`
    if (active) {
      play(played())
    }
  })
  // A scroll made by hand leaves the page where the reader put it.
  for (const type of ["wheel", "touchmove"]) {
    addEventListener(type, () => (following = false), { passive: true })
  }
  addEventListener("keydown", (event) => {
    if (!active || event.metaKey || event.ctrlKey || event.altKey) {
      return
    }
    const onControl =
      event.target instanceof Element &&
      event.target.closest("button, a") !== null
    if (event.key === " " && !onControl) {
      event.preventDefault()
      pause()
    } else if (event.key === "Escape") {
      stop()
    } else if (/^(Arrow|Page|Home|End)/.test(event.key)) {
      following = false
    }
  })
}
