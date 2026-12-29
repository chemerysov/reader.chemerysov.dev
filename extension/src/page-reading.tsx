// A page of another site as it is read aloud: the app's own bar, keys and
// highlights over the page's text, as on Reader's landing page
// (`src/site/listening.tsx`), with the player in the extension's own page.

import { Settings as SettingsIcon } from "lucide-react"
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import { BarButton, PlayerBar } from "@/components/player-bar"
import { usePortalContainer } from "@/components/portal"
import {
  type OnPage,
  type ReadingHandle,
  ReadingLayer,
} from "@/components/reading-layer"
import {
  inPopup,
  isEditable,
  isTabbed,
  keyOf,
  pressReadingKey,
  shortcuts,
} from "@/lib/keyboard"
import { plainText } from "@/lib/read-text"
import { boundaryOffset, rangeOf } from "@/lib/runs"
import type { Span } from "@/lib/segments"

import { Unfolding } from "./folded"
import {
  covered,
  type PageReads,
  type PageText,
  readPage,
  scrollerOf,
} from "./page-text"
import type { RemotePlayer } from "./remote-player"
import { SettingsPanel } from "./settings-panel"
import { isDeck, Turning } from "./slides"

// How long the bar says what went wrong, in milliseconds.
const FAILURE_SHOWN = 8000

// The element the extension draws in, by its tag.
const HOST = "READER-EXTENSION"

// What floats over the bar, while it is open.
const LISTS =
  "[data-slot='select-content'][data-open], [role='menu'][data-open]"
const NOTES = "[data-slot='popover-content'][data-open]"

// The room the bar takes at the bottom of the window, in pixels.
const ROOM = 96

/**
 * Lets the page scroll on past its end, so that its last lines can be read
 * clear of the bar. It lies below the page and moves nothing in it.
 */
function RoomBelow() {
  const room = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const place = () => {
      const { current } = room
      if (current !== null) {
        current.style.display = "none"
        const end = document.documentElement.scrollHeight
        current.style.top = `${end}px`
        current.style.display = ""
      }
    }
    place()
    const resized = new ResizeObserver(place)
    resized.observe(document.body)
    return () => resized.disconnect()
  }, [])
  return (
    <div
      ref={room}
      aria-hidden="true"
      className="pointer-events-none absolute left-0 w-px"
      style={{ height: ROOM }}
    />
  )
}

/** Takes the focus back from a frame that plays music or a video. */
function leavePlayer() {
  let focused = document.activeElement
  while (focused?.shadowRoot?.activeElement) {
    focused = focused.shadowRoot.activeElement
  }
  // Frames that may play by themselves, or are named players. Others, such as
  // a form for comments, may be typed in.
  if (
    focused instanceof HTMLIFrameElement &&
    (/autoplay|encrypted-media/.test(focused.allow) ||
      /player/i.test(focused.src))
  ) {
    focused.blur()
    window.focus()
  }
}

// The first words of what is read, to hear a voice with.
const EXCERPT = 300

/** What of the page the settings have read, to tell when that changes. */
const readsOf = (reads: PageReads) =>
  [
    reads.readAround,
    reads.readButtons,
    reads.readCaptions,
    reads.readCharts,
    reads.readFootnotes,
    reads.readFormulas,
    reads.readHidden,
    reads.readMarks,
    reads.readPictures,
    reads.readReferences,
    reads.readTables,
  ].join()

/** Where a place in one text of the page is in another. */
function moved(from: PageText, to: PageText, offset: number): number {
  const at = rangeOf(from.runs, offset, offset + 1)
  return at === null
    ? 0
    : boundaryOffset(
        to.runs,
        at.startContainer,
        at.startOffset,
        to.spoken.length
      )
}

type PageReadingProps = {
  player: RemotePlayer
  /** The page's text as the reading begins, or null when it has none. */
  page: PageText | null
  /** What is said in place of a reading that cannot be. */
  issue: string | null
  /** The reading is over, and the bar has nothing more to show. */
  onClose: () => void
}

export function PageReading({
  player,
  page: first,
  issue,
  onClose,
}: PageReadingProps) {
  const state = useSyncExternalStore(player.subscribe, player.getSnapshot)
  const chosen = useSyncExternalStore(player.subscribe, player.settings)
  const [page, setPage] = useState(first)
  const [following, setFollowing] = useState(true)
  const view = useMemo(() => ({ current: page?.root ?? null }), [page])
  const text = useMemo(
    () => (page === null ? null : plainText(page.spoken)),
    [page]
  )
  const folds = useMemo(
    () => (page === null ? null : new Unfolding(page.folds)),
    [page]
  )
  const onPage = useMemo<OnPage>(() => {
    const scroller = page === null ? null : scrollerOf(page.article)
    return {
      covered,
      foreign: true,
      reveal: (start, end) => folds?.show(start, end),
      ...(page !== null &&
        scroller !== null && {
          scroller: () => scroller,
          slides: new Turning(page.slides, scroller),
        }),
    }
  }, [page, folds])
  const stands = useMemo(() => page !== null && isDeck(page.slides), [page])
  const bar = useRef<HTMLDivElement>(null)
  // Keys that acted on the reading and are still down.
  const taken = useRef(new Set<string>())
  const layer = useRef<ReadingHandle>(null)
  const reading =
    !state.sample && (state.status === "playing" || state.status === "paused")
  // The settings are open, or were during this reading, which then waits to
  // be gone on with should a voice tried out have ended it.
  const [settling, setSettling] = useState(false)
  const [kept, setKept] = useState(false)
  const waits = kept && page !== null && !reading && !state.pending
  const failed = state.status === "error" || state.error !== null
  // What went wrong is said for a while, and then the bar goes.
  const [told, setTold] = useState(false)
  const troubled = (failed || issue !== null) && !told
  const over = state.finished && !state.sample
  const open =
    reading || state.pending || troubled || settling || (kept && !over)

  // What was opened to be read is closed once the reading is over.
  useEffect(() => {
    if (!reading) {
      folds?.close()
    }
    return () => folds?.close()
  }, [folds, reading])

  // What is read of the page was changed while it was paused: it goes on by
  // the new text.
  const outdated = useRef(false)

  function read(span?: Span) {
    if (page !== null) {
      outdated.current = false
      setFollowing(true)
      setTold(false)
      setKept(settling)
      player.read(page.spoken, span)
    }
  }

  function toggle() {
    if (reading && state.status === "playing") {
      player.pause()
    } else if (page !== null && (!reading || outdated.current)) {
      read({ start: player.place() ?? 0, end: page.spoken.length })
    } else {
      player.resume()
    }
  }

  function stop() {
    setSettling(false)
    setKept(false)
    setTold(true)
    player.stop()
  }

  function openSettings(wanted: boolean) {
    if (!wanted && state.sample) {
      player.stop()
    }
    setSettling(wanted)
    if (wanted) {
      setKept(reading || state.pending || kept)
    }
  }

  // A switch of what is read holds at once, from the sentence being read.
  const reads = readsOf(chosen)
  const readBy = useRef(reads)
  const readAnew = useEffectEvent(() => {
    const next = page === null ? null : readPage(player.settings())
    if (page === null || next === null || next.runs.length === 0) {
      return
    }
    const start = moved(page, next, player.place() ?? 0)
    setPage(next)
    player.movedTo(start)
    if (reading && state.status === "playing") {
      player.read(next.spoken, { start, end: next.spoken.length })
    } else {
      outdated.current = true
    }
  })
  useEffect(() => {
    if (reads !== readBy.current) {
      readBy.current = reads
      readAnew()
    }
  }, [reads])

  function follow() {
    setFollowing(true)
    layer.current?.showReading()
  }

  const close = useEffectEvent(onClose)
  useEffect(() => {
    if (!open) {
      close()
    }
  }, [open])

  useEffect(() => {
    if (!troubled || reading || state.pending) {
      return undefined
    }
    const timer = setTimeout(() => setTold(true), FAILURE_SHOWN)
    return () => clearTimeout(timer)
  }, [troubled, reading, state.pending])

  const floats = usePortalContainer()
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    // A key sent to the page to turn its slides.
    if (!event.isTrusted) {
      return
    }
    // A list or a menu that is open has the keys, also while its button still
    // has the focus; a note beside a setting has Escape.
    if (
      floats?.querySelector(
        event.key === "Escape" ? `${LISTS}, ${NOTES}` : LISTS
      )
    ) {
      return
    }
    // Where the key was pressed, also inside the bar's own frame.
    const [target = null] = event.composedPath()
    if (
      inPopup(target) ||
      isEditable(target) ||
      isEditable(event.target) ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    ) {
      return
    }
    if (event.key === "Escape") {
      if (settling) {
        openSettings(false)
        event.stopImmediatePropagation()
      } else {
        stop()
      }
      return
    }
    if (keyOf(event) === "s") {
      openSettings(!settling)
      event.preventDefault()
      event.stopImmediatePropagation()
      taken.current.add(event.code)
      return
    }
    const pressed = pressReadingKey(event, {
      reading,
      speed: state.speed,
      onToggle: reading || waits ? toggle : null,
      onStep: (direction) => player.step(direction),
      onFollow: follow,
      onSpeed: (speed) => player.setSpeed(speed),
    })
    if (pressed) {
      // The page's own keys do not act on it as well.
      event.stopImmediatePropagation()
      taken.current.add(event.code)
    }
  })
  useEffect(() => {
    const keys = taken.current
    // Some pages act on a key as it comes up.
    const onKeyUp = (event: KeyboardEvent) => {
      if (keys.delete(event.code)) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }
    // Before the page's own listeners.
    window.addEventListener("keydown", onKeyDown, true)
    window.addEventListener("keyup", onKeyUp, true)
    return () => {
      window.removeEventListener("keydown", onKeyDown, true)
      window.removeEventListener("keyup", onKeyUp, true)
    }
  }, [])

  // A press beside the bar closes the settings, and reads nothing.
  const dismissed = useRef(false)
  const onPress = useEffectEvent((event: PointerEvent) => {
    dismissed.current =
      settling &&
      !event
        .composedPath()
        .some((each) => each instanceof Element && each.tagName === HOST)
    if (dismissed.current) {
      openSettings(false)
    }
  })
  useEffect(() => {
    window.addEventListener("pointerdown", onPress, true)
    return () => window.removeEventListener("pointerdown", onPress, true)
  }, [])

  // A player embedded in the page, once pressed, would get every key.
  useEffect(() => {
    leavePlayer()
    const onBlur = () => {
      // The frame has the focus only once the window has lost it.
      setTimeout(() => {
        if (!isTabbed()) {
          leavePlayer()
        }
      })
    }
    window.addEventListener("blur", onBlur)
    return () => window.removeEventListener("blur", onBlur)
  }, [])

  return (
    <>
      <ReadingLayer
        view={view}
        text={text}
        runsOf={() => page?.runs ?? []}
        onPage={onPage}
        player={player}
        shown={open && page !== null}
        reading={reading}
        following={following && chosen.follow}
        lit={{ word: chosen.highlightWord, sentence: chosen.highlightSentence }}
        onScrollAway={() => setFollowing(false)}
        handle={layer}
        bar={bar}
        onRead={(span) => {
          if (!dismissed.current) {
            read(span)
          }
        }}
      />
      {open && page !== null && !stands && <RoomBelow />}
      {open && (
        <section
          aria-label="Reader"
          className="fixed inset-x-0 bottom-0 z-50 outline-none"
        >
          <PlayerBar
            ref={bar}
            state={state}
            hasText={page !== null}
            following={following || !chosen.follow}
            resumes={waits}
            notice={null}
            issue={told ? null : issue}
            more={
              <BarButton
                label="Settings"
                shortcut={shortcuts.settings}
                expanded={settling}
                onClick={() => openSettings(!settling)}
              >
                <SettingsIcon aria-hidden="true" />
              </BarButton>
            }
            panel={
              <SettingsPanel
                open={settling}
                focused={isTabbed()}
                player={player}
                state={state}
                excerpt={page?.spoken.slice(0, EXCERPT) ?? ""}
              />
            }
            onToggle={toggle}
            onStop={stop}
            onStep={(direction) => player.step(direction)}
            onSpeed={(speed) => player.setSpeed(speed)}
            onFollow={follow}
          />
        </section>
      )}
    </>
  )
}
