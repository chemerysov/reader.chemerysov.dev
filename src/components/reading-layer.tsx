import { cn } from "cn"
import { Check, Copy, Play } from "lucide-react"
import {
  type CSSProperties,
  type Ref,
  type RefObject,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"

import { Keys } from "@/components/keys"
import { Button } from "@/components/ui/button"
import { KbdGroup } from "@/components/ui/kbd"
import { Glide } from "@/lib/glide"
import { inPopup, isControl, shortcuts } from "@/lib/keyboard"
import { boundaryOffset, rangeOf, readRuns, type Run } from "@/lib/runs"
import type { ReadText } from "@/lib/read-text"
import type { Span } from "@/lib/segments"
import { sorted } from "@/lib/sorted"
import type { Player } from "@/speech/speech-player"

/** The slides of a page, which shows one at a time. */
export type Slides = {
  /**
   * Turns to the slide that holds what is read. Returns whether the page is
   * to be left where it is, rather than scrolled there.
   */
  show: (target: Range) => boolean
  /** Leaves the slides to the reader. */
  stop: () => void
  /** Whether the page is being moved to what is read. */
  isMoving: () => boolean
  /** Whether a press was on what turns the slides. */
  isTurnedBy: (event: Event) => boolean
}

/** A text that scrolls with the page around it rather than on its own. */
export type OnPage = {
  /** How much of the top of the window the page's header covers. */
  covered: () => number
  /**
   * What on the page is read text; the rest answers no click. Where none is
   * given, all of the view is.
   */
  readable?: string
  /** What scrolls the text, where that is not the page as a whole. */
  scroller?: () => HTMLElement
  /**
   * The page is another site's, read by the browser extension: Read
   * selection is placed in the document, and nothing of the page is changed.
   */
  foreign?: boolean
  /** Opens what the page keeps folded, as the reading comes to it. */
  reveal?: (start: number, end: number) => void
  slides?: Slides
}

// Half the width of the buttons a selection offers, which stay on the page.
const HALF = 156

type ReadingLayerProps = {
  /** What holds the text on the page. */
  view: RefObject<HTMLElement | null>
  text: ReadText | null
  runsOf?: (view: HTMLElement) => Run[]
  /**
   * The place in the text under a point of the screen, where the view knows
   * it better than the browser does.
   */
  locate?: (x: number, y: number) => number | null
  /** Given for a text that is part of a page. */
  onPage?: OnPage
  player: Pick<Player, "position">
  /** The text is shown to be read. */
  shown: boolean
  /** A reading plays or is paused. */
  reading: boolean
  /** What is being read is kept in sight. */
  following: boolean
  /** Whether the word and the sentence being heard are lit up. */
  lit: { word: boolean; sentence: boolean }
  /** The reader scrolled by hand during a reading. */
  onScrollAway: () => void
  /** Brings what is being read into sight, for Follow reading. */
  handle: Ref<ReadingHandle>
  /** The player bar, which a touch screen's Read selection sits above. */
  bar: RefObject<HTMLElement | null>
  /** Reads a span of the spoken text, asked for by a click or a selection. */
  onRead: (span: Span) => void
}

export type ReadingHandle = { showReading: () => void }

// What a click works by itself, so that it reads nothing.
const PRESSED =
  "a, button, summary, label, input, select, textarea, [role='button'], [role='link'], [role='tab'], [contenteditable]"

// Keys that scroll the view when it has the focus.
const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
])

const isNear = (
  { left, right, top, bottom, width }: DOMRect,
  x: number,
  y: number,
  aside = 12,
  below = 12
) =>
  width > 0 &&
  x > left - aside &&
  x < right + aside &&
  y > top - 12 &&
  y < bottom + below

/**
 * Whether a finger that missed a button of the bar came down there: beside
 * what floats over the text, or anywhere below the bar along its foot. To the
 * sides that bar's own share reaches both edges of a phone, where it leaves
 * too little of a line in sight to be meant.
 */
function isBesideBar(bar: HTMLElement | null, x: number, y: number): boolean {
  return Array.from(bar?.children ?? []).some((part) => {
    const place = part instanceof HTMLElement ? part.dataset["bar"] : undefined
    const box = part.getBoundingClientRect()
    if (place === undefined) {
      return isNear(box, x, y)
    }
    const glass = part.querySelector("[data-glass]")
    return (
      (place !== "floating" && isNear(box, x, y, 60, Infinity)) ||
      (glass !== null && isNear(glass.getBoundingClientRect(), x, y))
    )
  })
}

// How long after a press the page may start to move because of it, in
// milliseconds.
const ANSWERS = 1000

/** What scrolls a text: its view, or the page it is part of. */
const scrollerOf = (view: HTMLElement, onPage: OnPage | undefined) =>
  onPage === undefined
    ? view
    : (onPage.scroller?.() ?? document.documentElement)

/** Where on the screen a text is seen. */
function boxOf(
  view: HTMLElement,
  onPage: OnPage | undefined
): { top: number; height: number } {
  if (onPage === undefined) {
    return view.getBoundingClientRect()
  }
  const covered = onPage.covered()
  const scroller = scrollerOf(view, onPage)
  if (
    scroller === document.documentElement ||
    scroller === document.scrollingElement
  ) {
    return { top: covered, height: window.innerHeight - covered }
  }
  // A part of the page that scrolls by itself, as far as it is in the window.
  const box = scroller.getBoundingClientRect()
  const top = Math.max(box.top, covered)
  return { top, height: Math.min(box.bottom, window.innerHeight) - top }
}

/**
 * Brings what is read into sight in each part around it that scrolls
 * sideways, as a wide table does, up to `within`.
 */
function bringAcross(within: HTMLElement | null, target: Range) {
  const root = document.scrollingElement
  for (
    let element = target.startContainer.parentElement;
    element !== null && element !== within;
    element = element.parentElement
  ) {
    if (element.scrollWidth <= element.clientWidth + 1) {
      continue
    }
    const { direction, overflowX, scrollSnapType } = getComputedStyle(element)
    const scrolls =
      element === root
        ? ![overflowX, getComputedStyle(document.body).overflowX].some((each) =>
            /hidden|clip/.test(each)
          )
        : /auto|scroll/.test(overflowX)
    const read = target.getBoundingClientRect()
    if (!scrolls || read.width === 0) {
      continue
    }
    const start = element === root ? 0 : element.getBoundingClientRect().left
    const width = element.clientWidth
    if (
      read.left >= start - 1 &&
      Math.min(read.right, read.left + width * 0.3) <= start + width + 1
    ) {
      continue
    }
    // Where the part stops only at what it holds, it is sent there.
    const { startContainer: node } = target
    const held =
      scrollSnapType === "none"
        ? undefined
        : [...element.children].find((child) => child.contains(node))
    const by =
      held !== undefined && held.clientWidth <= width + 1
        ? held.getBoundingClientRect().left - start
        : read.left - start - width * 0.1
    // Safari goes past either end where it is asked to, and stays there.
    const room = element.scrollWidth - width
    const [least, most] = direction === "rtl" ? [-room, 0] : [0, room]
    element.scrollTo({
      left: Math.min(Math.max(element.scrollLeft + by, least), most),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    })
  }
}

/**
 * Holds the line being read a third of the way down where the text is seen:
 * scrolls there each time the reading goes on to a line below that, and
 * whenever it is out of sight above.
 */
function hold(
  view: HTMLElement,
  onPage: OnPage | undefined,
  target: Range,
  glide: Glide
) {
  if (onPage?.slides?.show(target) === true) {
    glide.stop()
    return
  }
  bringAcross(onPage === undefined ? view : null, target)
  const scroller = scrollerOf(view, onPage)
  // Words beside a part of the page that scrolls by itself.
  if (!scroller.contains(target.startContainer)) {
    return
  }
  const box = boxOf(view, onPage)
  // The first line of a sentence that has no timed words; an empty box is
  // the end of the line before it.
  const line =
    [...target.getClientRects()].find((rect) => rect.width > 0) ??
    target.getBoundingClientRect()
  // Words that have no place on the page, as those that describe a picture.
  if (line.height === 0) {
    return
  }
  const top = line.top - box.top
  const place = box.height / 3
  if (top <= place + 1 && top >= 48) {
    return
  }
  const to = Math.min(
    Math.max(scroller.scrollTop + top - place, 0),
    scroller.scrollHeight - scroller.clientHeight
  )
  if (Math.abs(to - scroller.scrollTop) >= 1) {
    glide.go(scroller, to, box.height)
  }
}

/**
 * Paints the whole view again. Safari repaints only the text of a highlight
 * that is cleared or removed, leaving the rest of its line box painted; a
 * change to the view's background, which stays clear, repaints all of it.
 */
function repaint(view: HTMLElement) {
  view.style.backgroundColor =
    view.style.backgroundColor === "" ? "rgb(255 255 255 / 0)" : ""
}

// How far beside its letters a text is still pointed at, in pixels: a finger
// is less exact than a mouse.
const BESIDE = { mouse: 3, touch: 14 }

type Letter = { at: number; box: DOMRect; between: number }

/** The letter of a run at a place in it, or the next one that way. */
function letterAt(
  run: Run | undefined,
  from: number,
  way: 1 | -1
): Letter | null {
  if (run === undefined) {
    return null
  }
  const { node } = run
  let place = from
  // The space between two words may be folded away, and has no box then.
  while (/\s/.test(node.data[place] ?? "")) {
    place += way
  }
  if (place < 0 || place >= node.length) {
    return null
  }
  const letter = new Range()
  letter.setStart(node, place)
  letter.setEnd(node, place + 1)
  const box = letter.getBoundingClientRect()
  // How high its line is, beyond the letter itself.
  const line =
    node.parentElement === null
      ? 0
      : Number.parseFloat(getComputedStyle(node.parentElement).lineHeight) || 0
  return {
    at: run.at + place,
    box,
    between: Math.max(0, (line - box.height) / 2) + 1,
  }
}

/**
 * The place in the spoken text under a point, if it falls on read text. The
 * browser gives the letter nearest to a point, however far away it is.
 */
function offsetAt(
  x: number,
  y: number,
  view: HTMLElement,
  runs: Run[],
  beside: number
): number | null {
  let node: Node | undefined
  let offset = 0
  if ("caretPositionFromPoint" in document) {
    const position = document.caretPositionFromPoint(x, y)
    node = position?.offsetNode
    offset = position?.offset ?? 0
  } else {
    // Safari before 26.2 has only the older, non-standard form.
    const range = (
      document as {
        caretRangeFromPoint?: (x: number, y: number) => Range | null
      }
    ).caretRangeFromPoint?.(x, y)
    node = range?.startContainer
    offset = range?.startOffset ?? 0
  }
  if (node === undefined || !view.contains(node)) {
    return null
  }
  const index = runs.findIndex((run) => run.node === node)
  const run = runs[index]
  if (run === undefined) {
    return null
  }
  // The letters on both sides of the place, which may be in other runs, as
  // far as they are on the line under the point.
  const last = runs[index - 1]
  const near = [
    letterAt(run, offset - 1, -1) ??
      letterAt(last, (last?.node.length ?? 0) - 1, -1),
    letterAt(run, offset, 1) ?? letterAt(runs[index + 1], 0, 1),
  ].flatMap((letter) =>
    letter !== null &&
    y >= letter.box.top - letter.between &&
    y <= letter.box.bottom + letter.between
      ? {
          at: letter.at,
          height: letter.box.height,
          away: Math.max(letter.box.left - x, 0, x - letter.box.right),
        }
      : []
  )
  const [first, second] = sorted(near, (a, b) => a.away - b.away)
  if (first === undefined) {
    return null
  }
  // Between two words of a line, also of one spread out to the margin, but
  // not between a number and what stands beside it, or two columns.
  const amid =
    second !== undefined && first.away + second.away <= first.height * 0.8
  return amid || first.away <= beside ? first.at : null
}

/**
 * What a text shown to be read does. Pointing at a sentence lights it up and
 * clicking it reads from there; selecting text offers to read just that. While
 * a reading plays, the sentence and the word being heard are highlighted, and
 * the text follows them line by line until the reader scrolls away. The
 * highlights paint over the text without changing the page's structure. The
 * app's view of a text and the landing page both have it.
 */
export function ReadingLayer({
  view: ref,
  text,
  runsOf = readRuns,
  locate,
  onPage,
  player,
  shown,
  reading,
  following,
  lit,
  onScrollAway,
  handle,
  bar,
  onRead,
}: ReadingLayerProps) {
  const [selection, setSelection] = useState<{
    span: Span
    /** Beside the selection, or above the bar when there is no place. */
    place: CSSProperties | null
  } | null>(null)
  const [copied, setCopied] = useState(false)
  const picked = useRef<Range | null>(null)
  const selecting = useRef(false)
  const hadSelection = useRef(false)
  const touched = useRef(false)

  // What is being read, kept for Follow reading, and what scrolls to it.
  const latest = useRef<Range | null>(null)
  const [glide] = useState(() => new Glide())
  // Scrolled by hand since the reading was last followed: known here at
  // once, before what holds this layer has heard of it.
  const strayed = useRef(false)
  // The last press on the page or step through its history, which may move the
  // page, and where what is read was on the screen then.
  const asked = useRef<{ when: number; read: Range | null; top: number }>(null)
  useImperativeHandle(
    handle,
    () => ({
      showReading() {
        strayed.current = false
        if (ref.current !== null && latest.current !== null) {
          hold(ref.current, onPage, latest.current, glide)
        }
      },
    }),
    [ref, onPage, glide]
  )
  const isFollowing = useEffectEvent(() => following && !strayed.current)
  useLayoutEffect(() => {
    if (following) {
      strayed.current = false
    }
  }, [following])
  const isLit = useEffectEvent(() => lit)
  const scrolledAway = useEffectEvent(() => onScrollAway())

  // Where each run of read text is on the page, found again when it changes.
  const runs = useRef<Run[]>([])
  const found = useRef(0)
  const findRuns = useEffectEvent(runsOf)
  useLayoutEffect(() => {
    runs.current =
      text === null || ref.current === null ? [] : findRuns(ref.current)
    found.current++
  }, [text, ref])

  // The sentence being read, and the word in it.
  useEffect(() => {
    const view = ref.current
    if (!reading || view === null || !("highlights" in CSS)) {
      return undefined
    }

    const sentence = new Highlight()
    const word = new Highlight()
    // Above the sentence, which is above the one under the pointer.
    sentence.priority = 1
    word.priority = 2
    CSS.highlights.set("reader-sentence", sentence)
    CSS.highlights.set("reader-word", word)

    const scroller = scrollerOf(view, onPage)
    // Scrolling by hand stops the text following the reading, until Follow
    // reading or the next reading; scrolling done here does not.
    const stray = () => {
      strayed.current = true
      glide.stop()
      onPage?.slides?.stop()
      scrolledAway()
    }
    // The extension turns a page's slides with events of its own, and what the
    // bar holds scrolls by itself.
    const isOnPage = (event: Event) =>
      event.isTrusted &&
      !(bar.current !== null && event.composedPath().includes(bar.current))
    const away = (event: Event) => {
      // So does a menu open over the page.
      if (isOnPage(event) && !inPopup(event.target)) {
        stray()
      }
    }
    const awayByKey = (event: Event) => {
      if (event instanceof KeyboardEvent && SCROLL_KEYS.has(event.key)) {
        away(event)
      }
    }
    const awayByScrollbar = (event: Event) => {
      if (
        event instanceof PointerEvent &&
        event.target === scroller &&
        event.offsetX > scroller.clientWidth
      ) {
        away(event)
      }
    }
    const awayByPress = (event: Event) => {
      if (onPage?.slides?.isTurnedBy(event) === true) {
        away(event)
      }
    }
    // A page moved by its own links and buttons, or by Back and Forward, is
    // left there too.
    const ask = (event: Event) => {
      if (isOnPage(event)) {
        // The page may have moved already when its history is stepped through.
        const read = event.type === "popstate" ? null : latest.current
        const top = read?.getBoundingClientRect().top ?? 0
        asked.current = { when: performance.now(), read, top }
      }
    }
    let scrolled = scroller.scrollTop
    const answer = () => {
      const { scrollTop } = scroller
      if (Math.abs(scrollTop - scrolled) < 1) {
        return
      }
      scrolled = scrollTop
      const own = glide.hasPut(scrollTop)
      const { when, read, top } = asked.current ?? { when: -ANSWERS }
      if (
        !own &&
        performance.now() - when < ANSWERS &&
        onPage?.slides?.isMoving() !== true &&
        // Something opened above what is read scrolls the page to hold it.
        (read == null ||
          Math.abs(read.getBoundingClientRect().top - (top ?? 0)) >= 1)
      ) {
        stray()
      }
    }
    const heardBy = scroller === view ? view : window
    const listening = new AbortController()
    const passive = { passive: true, signal: listening.signal }
    heardBy.addEventListener("wheel", away, passive)
    heardBy.addEventListener("touchmove", away, passive)
    heardBy.addEventListener("keydown", awayByKey, passive)
    heardBy.addEventListener("pointerdown", awayByScrollbar, passive)
    // Before the page itself hears of it.
    heardBy.addEventListener("click", awayByPress, {
      ...passive,
      capture: true,
    })

    if (onPage !== undefined) {
      const first = { capture: true, ...passive }
      window.addEventListener("click", ask, first)
      window.addEventListener("keydown", ask, first)
      window.addEventListener("popstate", ask, first)
      window.addEventListener("scroll", answer, first)
    }

    let shownKey = ""
    let frame = 0
    const tick = () => {
      const position = player.position()
      // Lit up again when the runs are found anew, as when the page being
      // read comes into sight.
      const key =
        position === null
          ? ""
          : `${position.chunk.start}:${position.word?.start ?? ""}:${found.current}`
      if (key !== shownKey && position !== null) {
        shownKey = key
        const { chunk } = position
        sentence.clear()
        word.clear()
        onPage?.reveal?.(chunk.start, chunk.start + chunk.text.length)
        const heard = rangeOf(
          runs.current,
          chunk.start,
          chunk.start + chunk.text.length
        )
        const current =
          position.word === null
            ? null
            : rangeOf(
                runs.current,
                chunk.start + position.word.start,
                chunk.start + position.word.end
              )
        if (heard !== null && isLit().sentence) {
          sentence.add(heard)
        }
        // Words said that are not printed there, as the name of a column
        // before each cell under it, are nowhere, and the view stays put.
        const followed = position.word === null ? heard : current
        if (followed !== null && !followed.collapsed) {
          if (current !== null && isLit().word) {
            word.add(current)
          }
          // The page may have moved a moment ago, with no word of it yet.
          if (asked.current !== null) {
            answer()
          }
          latest.current = followed
          if (isFollowing()) {
            hold(view, onPage, followed, glide)
          }
        } else if (heard === null) {
          latest.current = null
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(frame)
      latest.current = null
      glide.stop()
      onPage?.slides?.stop()
      listening.abort()
      sentence.clear()
      word.clear()
      CSS.highlights.delete("reader-sentence")
      CSS.highlights.delete("reader-word")
      if (onPage?.foreign !== true) {
        repaint(view)
      }
    }
    // The text cannot change while it is read.
  }, [reading, player, ref, onPage, glide, bar])

  // The sentence under the pointer is lit up to show where a click reads
  // from, and a click reads from its start to the end of the text. A click
  // that ends a selection, or only clears one, reads nothing, and one on a
  // link follows it.
  const sentenceUnder = useEffectEvent(
    (view: HTMLElement, on: Element | null, x: number, y: number) => {
      if (
        onPage?.readable !== undefined &&
        (on === null || on.closest(onPage.readable) === null)
      ) {
        return null
      }
      const offset =
        locate === undefined
          ? offsetAt(
              x,
              y,
              view,
              runs.current,
              touched.current ? BESIDE.touch : BESIDE.mouse
            )
          : locate(x, y)
      return offset === null ? null : (text?.sentenceAt(offset) ?? null)
    }
  )
  const readFrom = useEffectEvent((start: number) =>
    onRead({ start, end: text?.end ?? start })
  )
  useEffect(() => {
    const view = ref.current
    if (!shown || view === null) {
      return undefined
    }
    const highlight = "highlights" in CSS ? new Highlight() : null
    if (highlight !== null) {
      CSS.highlights.set("reader-hover", highlight)
    }
    let pointedAt = -1
    const leave = () => {
      pointedAt = -1
      highlight?.clear()
    }
    // Where the mouse is, while it is over the view.
    let mouse: { x: number; y: number } | null = null
    const look = () => {
      if (highlight === null || mouse === null) {
        return
      }
      const { x, y } = mouse
      const on = document.elementFromPoint(x, y)
      const sentence =
        selecting.current || on === null || !view.contains(on)
          ? null
          : sentenceUnder(view, on, x, y)
      const start = sentence?.start ?? -1
      if (start === pointedAt) {
        return
      }
      leave()
      pointedAt = start
      const range =
        sentence === null
          ? null
          : rangeOf(runs.current, sentence.start, sentence.end)
      if (range !== null) {
        highlight.add(range)
      }
    }
    const pointAt = (event: PointerEvent) => {
      if (event.pointerType === "mouse") {
        touched.current = false
        mouse = { x: event.clientX, y: event.clientY }
        look()
      }
    }
    const away = () => {
      mouse = null
      leave()
    }
    // The text goes on under a mouse that rests, as when the page scrolls.
    let frame = 0
    const moved = () => {
      if (mouse !== null) {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(look)
      }
    }
    const press = (event: PointerEvent) => {
      hadSelection.current = window.getSelection()?.isCollapsed === false
      selecting.current = event.pointerType === "mouse"
      touched.current = event.pointerType === "touch"
      leave()
    }
    const click = (event: MouseEvent) => {
      if (
        event.detail > 1 ||
        window.getSelection()?.isCollapsed === false ||
        hadSelection.current ||
        (touched.current &&
          isBesideBar(bar.current, event.clientX, event.clientY)) ||
        (event.target instanceof Element &&
          event.target.closest(PRESSED) !== null)
      ) {
        return
      }
      const sentence = sentenceUnder(
        view,
        event.target instanceof Element ? event.target : null,
        event.clientX,
        event.clientY
      )
      if (sentence !== null) {
        asked.current = null
        readFrom(sentence.start)
      }
    }
    const listening = new AbortController()
    const { signal } = listening
    view.addEventListener("pointermove", pointAt, { signal })
    view.addEventListener("pointerleave", away, { signal })
    window.addEventListener("scroll", moved, {
      signal,
      capture: true,
      passive: true,
    })
    view.addEventListener("pointerdown", press, { signal })
    view.addEventListener("click", click, { signal })
    return () => {
      listening.abort()
      cancelAnimationFrame(frame)
      highlight?.clear()
      if (highlight !== null) {
        CSS.highlights.delete("reader-hover")
      }
    }
  }, [shown, ref, bar])

  // A selection in the view offers to read it, by a button above it.
  useEffect(() => {
    if (!shown) {
      return undefined
    }
    const update = () => {
      const view = ref.current
      const selected = window.getSelection()
      if (
        view === null ||
        text === null ||
        selected === null ||
        selected.rangeCount === 0 ||
        selected.isCollapsed ||
        selecting.current
      ) {
        setSelection(null)
        return
      }
      const chosen = selected.getRangeAt(0)
      if (!view.contains(chosen.commonAncestorContainer)) {
        setSelection(null)
        return
      }
      const span = text.wholeWords(
        boundaryOffset(
          runs.current,
          chosen.startContainer,
          chosen.startOffset,
          text.end
        ),
        boundaryOffset(
          runs.current,
          chosen.endContainer,
          chosen.endOffset,
          text.end
        )
      )
      picked.current = chosen.cloneRange()
      const rect = chosen.getBoundingClientRect()
      // What Read selection is placed in: the view's frame, or the page.
      const frame = (
        onPage === undefined
          ? view.parentElement
          : onPage.foreign === true
            ? document.documentElement
            : document.body
      )?.getBoundingClientRect()
      if (span === null || frame === undefined) {
        setSelection(null)
        return
      }
      // A touch screen puts its own menu above or below the selection, so
      // there the button waits above the bar.
      if (touched.current) {
        setSelection({ span, place: null })
        return
      }
      // Clear of the text it covers, as a selection toolbar sits; below the
      // selection when there is no room above. The button is 24 px high.
      const above = rect.top - 24 - 8
      setSelection({
        span,
        place: {
          left: Math.min(
            Math.max(rect.left + rect.width / 2 - frame.left, HALF),
            frame.width - HALF
          ),
          top:
            (above < boxOf(view, onPage).top + 8 ? rect.bottom + 8 : above) -
            frame.top,
        },
      })
    }
    const released = () => {
      selecting.current = false
      requestAnimationFrame(update)
    }
    document.addEventListener("selectionchange", update)
    document.addEventListener("pointerup", released)
    return () => {
      document.removeEventListener("selectionchange", update)
      document.removeEventListener("pointerup", released)
    }
  }, [shown, ref, text, onPage])

  function readSelection(span: Span) {
    onRead(span)
    window.getSelection()?.removeAllRanges()
    setSelection(null)
  }

  // Copies as the browser's own Copy does, with the lines of a PDF put
  // together (./pdf-selection.ts): no other call leaves the copying to it.
  function copySelection() {
    const selected = window.getSelection()
    // Safari on iOS lets the selection go as the button is pressed.
    if (selected?.isCollapsed === true && picked.current !== null) {
      selected.removeAllRanges()
      selected.addRange(picked.current)
    }
    if (document.execCommand("copy")) {
      setCopied(true)
    }
  }

  // Said for a moment, and no longer than the selection is offered.
  useEffect(() => {
    if (!copied) {
      return undefined
    }
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])

  // Enter reads the selection offered, unless a control has the focus.
  const offered = shown && selection !== null
  const readOffered = useEffectEvent(() => {
    if (selection !== null) {
      readSelection(selection.span)
    }
  })
  useEffect(() => {
    if (!offered) {
      return undefined
    }
    const press = (event: KeyboardEvent) => {
      if (
        event.key === "Enter" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !isControl(event.target) &&
        !inPopup(event.target)
      ) {
        event.preventDefault()
        readOffered()
      }
    }
    document.addEventListener("keydown", press)
    return () => document.removeEventListener("keydown", press)
  }, [offered])

  if (!offered) {
    return null
  }
  const offer = (
    <div
      // Keeps the selection while a button is pressed.
      onPointerDown={(event) => event.preventDefault()}
      {...(selection.place !== null && { style: selection.place })}
      className={cn(
        "flex w-max gap-1.5",
        selection.place === null
          ? "pointer-events-auto order-first"
          : "absolute z-10 -translate-x-1/2"
      )}
    >
      <Button
        size="sm"
        onClick={() => readSelection(selection.span)}
        aria-keyshortcuts={shortcuts.readSelection.aria}
        className="gap-3 shadow-lg shadow-black/10 pointer-fine:pr-1"
      >
        <span className="flex items-center gap-1.5">
          <Play className="fill-current" aria-hidden="true" />
          Read selection
        </span>
        {/* Touch screens have no keys to press. */}
        <Keys
          shortcut={shortcuts.readSelection}
          className="h-4 min-w-4 bg-primary-key text-primary-foreground pointer-coarse:hidden"
        />
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={copySelection}
        aria-keyshortcuts={shortcuts.copy.aria}
        className="gap-3 bg-popover shadow-lg shadow-black/10 hover:bg-muted dark:bg-popover dark:hover:bg-muted pointer-fine:pr-1"
      >
        <span className="flex items-center gap-1.5">
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {/* As wide with either word, so that nothing moves. */}
          <span className="grid text-left" aria-live="polite">
            <span className={cn("[grid-area:1/1]", copied && "invisible")}>
              Copy
            </span>
            <span className={cn("[grid-area:1/1]", !copied && "invisible")}>
              Copied
            </span>
          </span>
        </span>
        <KbdGroup className="gap-0.5 pointer-coarse:hidden">
          <Keys shortcut={shortcuts.copy} className="h-4 min-w-4" />
        </KbdGroup>
      </Button>
    </div>
  )
  return selection.place === null && bar.current !== null
    ? createPortal(offer, bar.current)
    : offer
}
