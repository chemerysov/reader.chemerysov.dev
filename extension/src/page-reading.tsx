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
import {
  type OnPage,
  type ReadingHandle,
  ReadingLayer,
} from "@/components/reading-layer"
import { inPopup, isEditable, isTabbed, pressReadingKey } from "@/lib/keyboard"
import { plainText } from "@/lib/read-text"
import type { Span } from "@/lib/segments"

import { Unfolding } from "./folded"
import { covered, type PageText, scrollerOf } from "./page-text"
import type { ToBackground } from "./protocol"
import type { RemotePlayer } from "./remote-player"

// How long the bar says what went wrong, in milliseconds.
const FAILURE_SHOWN = 8000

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

const SETTINGS: ToBackground = { type: "settings" }

type PageReadingProps = {
  player: RemotePlayer
  /** The page's text, or null when it has none. */
  page: PageText | null
  /** What is said in place of a reading that cannot be. */
  issue: string | null
  /** The reading is over, and the bar has nothing more to show. */
  onClose: () => void
}

export function PageReading({
  player,
  page,
  issue,
  onClose,
}: PageReadingProps) {
  const state = useSyncExternalStore(player.subscribe, player.getSnapshot)
  const chosen = useSyncExternalStore(player.subscribe, player.shown)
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
      ...(scroller !== null && { scroller: () => scroller }),
    }
  }, [page, folds])
  const bar = useRef<HTMLDivElement>(null)
  // Keys that acted on the reading and are still down.
  const taken = useRef(new Set<string>())
  const layer = useRef<ReadingHandle>(null)
  const reading = state.status === "playing" || state.status === "paused"
  const failed = state.status === "error" || state.error !== null
  // What went wrong is said for a while, and then the bar goes.
  const [told, setTold] = useState(false)
  const troubled = (failed || issue !== null) && !told
  const open = reading || state.pending || troubled

  // What was opened to be read is closed once the reading is over.
  useEffect(() => {
    if (!reading) {
      folds?.close()
    }
    return () => folds?.close()
  }, [folds, reading])

  function read(span?: Span) {
    if (page !== null) {
      setFollowing(true)
      setTold(false)
      player.read(page.spoken, span)
    }
  }

  function toggle() {
    if (state.status === "playing") {
      player.pause()
    } else if (state.status === "paused") {
      player.resume()
    }
  }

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

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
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
      player.stop()
      setTold(true)
      return
    }
    const pressed = pressReadingKey(event, {
      reading,
      speed: state.speed,
      onToggle: reading ? toggle : null,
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
        onRead={read}
      />
      {open && page !== null && <RoomBelow />}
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
            resumes={false}
            notice={null}
            issue={told ? null : issue}
            more={
              <BarButton
                label="Voices and settings"
                onClick={() => void chrome.runtime.sendMessage(SETTINGS)}
              >
                <SettingsIcon aria-hidden="true" />
              </BarButton>
            }
            onToggle={toggle}
            onStop={() => {
              player.stop()
              setTold(true)
            }}
            onStep={(direction) => player.step(direction)}
            onSpeed={(speed) => player.setSpeed(speed)}
            onFollow={follow}
          />
        </section>
      )}
    </>
  )
}
