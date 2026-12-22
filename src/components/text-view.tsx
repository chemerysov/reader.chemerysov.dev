import { cn } from "cn"
import { Play } from "lucide-react"
import {
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type Ref,
  type RefObject,
  type UIEvent,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react"

import { Keys } from "@/components/keys"
import { Button } from "@/components/ui/button"
import type { TextDocument } from "@/lib/document"
import { shortcuts } from "@/lib/keyboard"
import {
  boundaryOffset,
  rangeOf,
  readRuns,
  type Run,
  spokenOffset,
} from "@/lib/runs"
import { sentenceAt, type Span, wholeWords } from "@/lib/segments"
import type { SpeechPlayer } from "@/speech/speech-player"

type TextViewProps = {
  /** The text as shown and read, while the view is shown. */
  textDocument: TextDocument | null
  player: SpeechPlayer
  /** Shown in place of the text field. */
  shown: boolean
  /** A reading plays or is paused. */
  reading: boolean
  /** The view keeps what is being read in sight. */
  following: boolean
  /** Whether the word and the sentence being heard are lit up. */
  lit: { word: boolean; sentence: boolean }
  /** The reader scrolled by hand during a reading. */
  onScrollAway: () => void
  /** Brings what is being read into sight, for Follow reading. */
  handle: Ref<TextViewHandle>
  className: string
  ref: RefObject<HTMLDivElement | null>
  /** The player bar, which a touch screen's Read selection sits above. */
  bar: RefObject<HTMLElement | null>
  onScroll: (event: UIEvent<HTMLElement>) => void
  /** Reads a span of the spoken text, asked for by a click or a selection. */
  onRead: (span: Span) => void
}

export type TextViewHandle = { showReading: () => void }

// Keys that scroll the view when it has the focus.
const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
])

/**
 * Holds the line being read a third of the way down the view: scrolls there
 * each time the reading goes on to a line below that, and whenever it is out
 * of sight above. Returns where the view was sent, so that the next words on
 * the same line do not send it again while it is still on its way.
 */
function hold(
  view: HTMLElement,
  target: Range,
  aim: number | null
): number | null {
  const box = view.getBoundingClientRect()
  // The first line of a sentence that has no timed words; an empty box is
  // the end of the line before it.
  const line =
    [...target.getClientRects()].find((rect) => rect.width > 0) ??
    target.getBoundingClientRect()
  const top = line.top - box.top
  const place = box.height / 3
  const to = Math.min(
    Math.max(view.scrollTop + top - place, 0),
    view.scrollHeight - view.clientHeight
  )
  if (
    (top <= place + 1 && top >= 48) ||
    (aim !== null && Math.abs(to - aim) < line.height / 2)
  ) {
    return aim
  }
  view.scrollTo({
    top: to,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  })
  return to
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

/** The place in the spoken text under a point, if it falls on read text. */
function offsetAt(x: number, y: number, view: HTMLElement): number | null {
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
  return node !== undefined && view.contains(node)
    ? spokenOffset(node, offset)
    : null
}

/**
 * The text as a document. Pointing at a sentence lights it up and clicking it
 * reads from there; selecting text offers to read just that. While a reading
 * plays, the sentence and the word being heard are highlighted, and the view
 * follows them line by line until the reader scrolls away. The highlights paint over
 * the text without changing the page's structure.
 */
export function TextView({
  textDocument,
  player,
  shown,
  reading,
  following,
  lit,
  onScrollAway,
  handle,
  className,
  ref,
  bar,
  onScroll,
  onRead,
}: TextViewProps) {
  const [selection, setSelection] = useState<{
    span: Span
    place: CSSProperties
  } | null>(null)
  const selecting = useRef(false)
  const hadSelection = useRef(false)
  const touched = useRef(false)
  const spoken = textDocument?.spoken ?? ""

  // What is being read, kept for Follow reading, and where the view was last
  // sent to keep it in sight.
  const latest = useRef<Range | null>(null)
  const aim = useRef<number | null>(null)
  useImperativeHandle(
    handle,
    () => ({
      showReading() {
        if (ref.current !== null && latest.current !== null) {
          aim.current = hold(ref.current, latest.current, null)
        }
      },
    }),
    [ref]
  )
  const isFollowing = useEffectEvent(() => following)
  const isLit = useEffectEvent(() => lit)
  const scrolledAway = useEffectEvent(() => onScrollAway())

  // Where each run of read text is on the page, found again when it changes.
  const runs = useRef<Run[]>([])
  useLayoutEffect(() => {
    runs.current =
      textDocument === null || ref.current === null ? [] : readRuns(ref.current)
  }, [textDocument, ref])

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

    // Scrolling by hand stops the view following the reading, until Follow
    // reading or the next reading; the view's own scrolling does not.
    const away = () => {
      aim.current = null
      scrolledAway()
    }
    const awayByKey = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) {
        away()
      }
    }
    const awayByScrollbar = (event: globalThis.PointerEvent) => {
      if (event.target === view && event.offsetX > view.clientWidth) {
        away()
      }
    }
    view.addEventListener("wheel", away, { passive: true })
    view.addEventListener("touchmove", away, { passive: true })
    view.addEventListener("keydown", awayByKey)
    view.addEventListener("pointerdown", awayByScrollbar)

    let shownKey = ""
    let frame = 0
    const tick = () => {
      const position = player.position()
      const key =
        position === null
          ? ""
          : `${position.chunk.start}:${position.word?.start ?? ""}`
      if (key !== shownKey && position !== null) {
        shownKey = key
        const { chunk } = position
        sentence.clear()
        word.clear()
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
        if (current !== null && isLit().word) {
          word.add(current)
        }
        const followed = current ?? heard
        latest.current = followed
        if (followed !== null && isFollowing()) {
          aim.current = hold(view, followed, aim.current)
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(frame)
      latest.current = null
      aim.current = null
      view.removeEventListener("wheel", away)
      view.removeEventListener("touchmove", away)
      view.removeEventListener("keydown", awayByKey)
      view.removeEventListener("pointerdown", awayByScrollbar)
      sentence.clear()
      word.clear()
      CSS.highlights.delete("reader-sentence")
      CSS.highlights.delete("reader-word")
      repaint(view)
    }
    // The text cannot change while it is read: its field is hidden then.
  }, [reading, player, ref])

  // The sentence under the pointer, lit up to show where a click reads from.
  const hover = useRef<{ highlight: Highlight; key: number } | null>(null)
  useEffect(() => {
    if (!shown || !("highlights" in CSS)) {
      return undefined
    }
    const highlight = new Highlight()
    CSS.highlights.set("reader-hover", highlight)
    hover.current = { highlight, key: -1 }
    return () => {
      highlight.clear()
      CSS.highlights.delete("reader-hover")
      hover.current = null
    }
  }, [shown])

  const pointAt = (event: PointerEvent<HTMLDivElement>) => {
    const current = hover.current
    const view = ref.current
    if (current === null || view === null || event.pointerType !== "mouse") {
      return
    }
    const offset = selecting.current
      ? null
      : offsetAt(event.clientX, event.clientY, view)
    const sentence = offset === null ? null : sentenceAt(spoken, offset)
    const key = sentence?.start ?? -1
    if (key === current.key) {
      return
    }
    current.key = key
    current.highlight.clear()
    const range =
      sentence === null
        ? null
        : rangeOf(runs.current, sentence.start, sentence.end)
    if (range !== null) {
      current.highlight.add(range)
    }
  }

  const leave = () => {
    if (hover.current !== null) {
      hover.current.key = -1
      hover.current.highlight.clear()
    }
  }

  // A click reads from the start of its sentence to the end of the text. A
  // click that ends a selection, or only clears one, reads nothing, and one
  // on a link follows it.
  const click = (event: MouseEvent<HTMLDivElement>) => {
    const view = ref.current
    const selected = window.getSelection()?.isCollapsed === false
    if (
      view === null ||
      event.detail > 1 ||
      selected ||
      hadSelection.current ||
      (event.target instanceof Element && event.target.closest("a") !== null)
    ) {
      return
    }
    const offset = offsetAt(event.clientX, event.clientY, view)
    const sentence = offset === null ? null : sentenceAt(spoken, offset)
    if (sentence !== null) {
      onRead({ start: sentence.start, end: spoken.length })
    }
  }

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
        selected === null ||
        selected.rangeCount === 0 ||
        selected.isCollapsed ||
        selecting.current
      ) {
        setSelection(null)
        return
      }
      const range = selected.getRangeAt(0)
      if (!view.contains(range.commonAncestorContainer)) {
        setSelection(null)
        return
      }
      const span = wholeWords(
        spoken,
        boundaryOffset(
          runs.current,
          range.startContainer,
          range.startOffset,
          spoken.length
        ),
        boundaryOffset(
          runs.current,
          range.endContainer,
          range.endOffset,
          spoken.length
        )
      )
      const rect = range.getBoundingClientRect()
      const box = view.parentElement?.getBoundingClientRect()
      if (span === null || box === undefined) {
        setSelection(null)
        return
      }
      // A touch screen puts its own menu above or below the selection, so
      // there the button waits above the bar.
      if (touched.current) {
        const barTop = bar.current?.getBoundingClientRect().top ?? box.bottom
        setSelection({
          span,
          place: { left: box.width / 2, bottom: box.bottom - barTop + 8 },
        })
        return
      }
      // Clear of the text it covers, as a selection toolbar sits; below the
      // selection when there is no room above. The button is 24 px high.
      const above = rect.top - box.top - 24 - 8
      setSelection({
        span,
        place: {
          left: Math.min(
            Math.max(rect.left + rect.width / 2 - box.left, 72),
            box.width - 72
          ),
          top: above < 8 ? rect.bottom - box.top + 8 : above,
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
  }, [shown, ref, bar, spoken])

  function readSelection(span: Span) {
    onRead(span)
    window.getSelection()?.removeAllRanges()
    setSelection(null)
  }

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
        (event.target === ref.current || event.target === document.body)
      ) {
        event.preventDefault()
        readOffered()
      }
    }
    document.addEventListener("keydown", press)
    return () => document.removeEventListener("keydown", press)
  }, [offered, ref])

  return (
    <>
      {/* A click is the pointer's way to read from a sentence; the keyboard
          has Read aloud and its shortcut. */}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div
        ref={ref}
        hidden={!shown}
        // Focusable, so that the keyboard can scroll it.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A scrolling region is reached by the keyboard.
        tabIndex={0}
        aria-label="Text"
        aria-description="Click a sentence to read from it, or select text to read just that."
        onScroll={onScroll}
        onPointerMove={pointAt}
        onPointerLeave={leave}
        onPointerDown={(event) => {
          hadSelection.current = window.getSelection()?.isCollapsed === false
          selecting.current = event.pointerType === "mouse"
          touched.current = event.pointerType === "touch"
          leave()
        }}
        onClick={click}
        className={cn(
          className,
          textDocument?.markdown === true
            ? "whitespace-pre-line"
            : "whitespace-pre-wrap"
        )}
      >
        {textDocument?.content}
      </div>
      {offered && (
        <Button
          size="sm"
          // Keeps the selection while the button is pressed.
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => readSelection(selection.span)}
          aria-keyshortcuts={shortcuts.readSelection.aria}
          style={selection.place}
          className="absolute z-10 -translate-x-1/2 gap-3 shadow-lg shadow-black/10 pointer-fine:pr-1"
        >
          <span className="flex items-center gap-1.5">
            <Play className="fill-current" aria-hidden="true" />
            Read selection
          </span>
          {/* Touch screens have no keys to press. */}
          <Keys
            shortcut={shortcuts.readSelection}
            className="h-4 min-w-4 bg-primary-foreground/15 text-primary-foreground pointer-coarse:hidden"
          />
        </Button>
      )}
    </>
  )
}
