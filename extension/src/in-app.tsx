// A website open in the iOS app as it is read aloud (`SiteReading.swift`):
// the extension's reading of the page, with the voice, the controls and the
// settings the app's own. It runs in a world of its own beside the page's
// scripts, and draws nothing in the page but the highlights.

import { createRef } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import type { ReadingHandle } from "@/components/reading-layer"
import { plainText } from "@/lib/read-text"
import { boundaryOffset, rangeOf } from "@/lib/runs"
import type { Span } from "@/lib/segments"
import { DEFAULTS } from "@/lib/settings-defaults"
import type { Position } from "@/speech/speech-player"

import { HIGHLIGHTS } from "./highlights"
import {
  covered,
  firstInSight,
  type PageText,
  readPage,
  scrollerOf,
} from "./page-text"
import { SitePage, type Told } from "./site-page"
import { isDeck } from "./slides"

/** What the page tells the app. */
type ToApp =
  /** The page's text, whenever it is found to be another. */
  | { type: "page"; spoken: string }
  /** A tap asks for a reading from a place on. */
  | { type: "read"; start: number }
  /** The reader scrolled away from what is read. */
  | { type: "strayed" }
  /** Whether links or buttons stay at the foot of the window. */
  | { type: "foot"; held: boolean }

declare const webkit: {
  messageHandlers: { reader: { postMessage: (message: ToApp) => void } }
}
const tell = (message: ToApp) =>
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- The app's own, not a window's.
  webkit.messageHandlers.reader.postMessage(message)

// How long a page that changes is left to settle before its text is found
// again, in milliseconds, and how many times longer than finding it takes.
const SETTLES = 400
const RESTS = 20

// How often the foot of the window is looked at, in milliseconds.
const LOOKS = 400

// How long a page is held at the place shown, in milliseconds.
const HOLDS = 5000

let told: Told = {
  reading: false,
  following: true,
  word: true,
  sentence: true,
  reads: {},
}
let page: PageText | null = null
/** The text the app knows of, once it has been told. */
let known: string | null = null
let position: Position | null = null

const player = { position: () => position }
const layer = createRef<ReadingHandle>()

// Never put in the page: what the layer would draw there, the app has.
const root = createRoot(document.createElement("div"))
const render = () =>
  flushSync(() =>
    root.render(
      <SitePage
        page={page}
        told={told}
        player={player}
        layer={layer}
        onStray={() => tell({ type: "strayed" })}
        onRead={(start) => tell({ type: "read", start })}
      />
    )
  )

/** Finds the page's text as it is now. */
function find(): PageText | null {
  const found = readPage({ ...DEFAULTS, ...told.reads })
  return found.runs.length === 0 ? null : found
}

/** Finds the text again, and tells the app where it is another. */
function renew() {
  const next = find()
  if (told.reading) {
    // A page drawn anew under a reading goes on being lit where it says the
    // same; the reading itself never changes.
    if (next !== null && next.spoken === known) {
      page = next
      render()
    }
    return
  }
  page = next
  render()
  const spoken = next?.spoken ?? ""
  if (spoken !== known) {
    known = spoken
    tell({ type: "page", spoken })
  }
}

// A place shown is held while what arrives late, such as typefaces and
// pictures, moves the page, until a finger is on it.
let shown: number | null = null
let until = 0
function show() {
  if (shown === null || told.reading || performance.now() > until) {
    return
  }
  const at = page === null ? null : rangeOf(page.runs, shown, shown + 1)
  if (page === null || at === null) {
    return
  }
  const scroller = scrollerOf(page.article)
  const { height, top } = at.getBoundingClientRect()
  const off = top - window.innerHeight / 3
  if (height > 0 && Math.abs(off) > 1 && scroller.contains(at.startContainer)) {
    scroller.scrollBy({ top: off, behavior: "instant" })
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
let took = 0
function renewSoon() {
  clearTimeout(timer)
  timer = setTimeout(
    () => {
      if (
        told.reading &&
        page?.runs.every(({ node }) => node.isConnected) === true
      ) {
        return
      }
      const began = performance.now()
      renew()
      took = performance.now() - began
    },
    Math.max(SETTLES, took * RESTS)
  )
}

Object.assign(globalThis, {
  readerTell(next: Told) {
    const reads = JSON.stringify(told.reads) !== JSON.stringify(next.reads)
    const ended = told.reading && !next.reading
    told = next
    if (ended) {
      position = null
    }
    render()
    if (reads || ended) {
      renew()
    }
  },
  /** The text to read now, and where a reading of what is in sight starts. */
  readerText(): { spoken: string; start: number } | null {
    page = find()
    known = page?.spoken ?? ""
    render()
    return page === null
      ? null
      : { spoken: page.spoken, start: firstInSight(page, covered()) }
  },
  /** What is heard: the sentence, and where in it the word is, or -1. */
  readerHears(start: number, end: number, from: number, to: number) {
    position =
      page === null || start < 0
        ? null
        : {
            chunk: {
              text: page.spoken.slice(start, end),
              start,
              language: "en",
              runsOn: false,
            },
            word: from < 0 ? null : { start: from, end: to, from: 0, to: 0 },
          }
  },
  /** Shows a place of the text, a third of the way down as in a reading. */
  readerGo(place: number) {
    shown = place
    until = performance.now() + HOLDS
    show()
  },
  /** The page is another by its address, whatever its text. */
  readerAnew() {
    known = null
    renew()
  },
  readerShows() {
    layer.current?.showReading()
  },
  /** What is selected, as a stretch of the text, in whole words. */
  readerSelection(): Span | null {
    const selection = getSelection()
    if (page === null || selection === null || selection.rangeCount === 0) {
      return null
    }
    const range = selection.getRangeAt(0)
    const end = page.spoken.length
    const span =
      range.collapsed || !range.intersectsNode(page.root)
        ? null
        : plainText(page.spoken).wholeWords(
            boundaryOffset(
              page.runs,
              range.startContainer,
              range.startOffset,
              end
            ),
            boundaryOffset(page.runs, range.endContainer, range.endOffset, end)
          )
    selection.removeAllRanges()
    return span
  },
})

// The app's own (`Site.swift`), so that a page has its size from the start.
// Changed while the page is open, it leaves in sight what was.
const sizing: unknown = Reflect.get(globalThis, "readerSize")
Object.assign(globalThis, {
  readerSize(size: number) {
    const place = page === null ? 0 : firstInSight(page, covered())
    const at = page && rangeOf(page.runs, place, place + 1)
    const before = at?.getBoundingClientRect().top ?? 0
    if (typeof sizing === "function") {
      sizing(size)
    }
    if (page !== null && at && scrollY > 0) {
      scrollerOf(page.article).scrollBy({
        top: at.getBoundingClientRect().top - before,
        behavior: "instant",
      })
    }
  },
})

// What a page keeps at the foot of the window would lie under the app's
// controls. It comes and goes in many ways, none of which is told of.
let foot = false
let scrolled = 0
function lookAtFoot() {
  // Never while the page moves, which it would hold up.
  if (performance.now() - scrolled < LOOKS) {
    return
  }
  const height = Math.min(
    innerHeight,
    document.documentElement.clientHeight || innerHeight
  )
  const held =
    // Slides fill the window, down to its foot.
    (page !== null && isDeck(page.slides)) ||
    [0.1, 0.5, 0.9].some((across) =>
      [6, 40].some((up) => {
        let at = document.elementFromPoint(innerWidth * across, height - up)
        while (
          at !== null &&
          (getComputedStyle(at).position !== "fixed" ||
            at.querySelector("a, button, input") === null)
        ) {
          at = at.parentElement
        }
        return at !== null
      })
    )
  if (held !== foot) {
    foot = held
    tell({ type: "foot", held })
  }
}
setInterval(lookAtFoot, LOOKS)
addEventListener("scroll", () => (scrolled = performance.now()), {
  passive: true,
})

const sheet = new CSSStyleSheet()
sheet.replaceSync(HIGHLIGHTS)
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]

renew()
new MutationObserver(renewSoon).observe(document.documentElement, {
  childList: true,
  characterData: true,
  subtree: true,
})
// Styles and pictures that came later show or hide what is read.
addEventListener("load", renewSoon)

new ResizeObserver(show).observe(document.body)
addEventListener("touchstart", () => (shown = null), { passive: true })

// Left, the page is kept as it is for the way back, and is told of nothing
// meanwhile: no reading goes on in it.
addEventListener("pagehide", () => {
  told = { ...told, reading: false }
  shown = null
  position = null
  render()
})
addEventListener("pageshow", ({ persisted }) => {
  if (persisted) {
    foot = false
    known = null
    renew()
  }
})
