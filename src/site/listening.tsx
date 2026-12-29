// The landing page as it is read aloud: the app's own player, bar, keys and
// highlights, over the page's text and its recording (`recording.ts`).

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import { PlayerBar } from "@/components/player-bar"
import {
  type OnPage,
  type ReadingHandle,
  ReadingLayer,
} from "@/components/reading-layer"
import { inPopup, isEditable, pressReadingKey } from "@/lib/keyboard"
import { plainText } from "@/lib/read-text"
import type { Run } from "@/lib/runs"
import type { Span } from "@/lib/segments"
import { useSettings } from "@/lib/settings"
import type { SpeechPlayer } from "@/speech/speech-player"

import { SPOKEN, STARTS } from "./recording"

const TEXT = plainText(SPOKEN)
const ON_PAGE: OnPage = {
  covered: () => document.querySelector("header")?.offsetHeight ?? 0,
  readable: "[data-narrated]",
}
// How long the bar says that the recording did not arrive, in milliseconds.
const FAILURE_SHOWN = 8000

/** The text nodes of what is read, a link within it apart. */
function runsOf(): Run[] {
  return [...document.querySelectorAll("[data-narrated]")].flatMap(
    (piece, i) => {
      const runs: Run[] = []
      const walker = document.createTreeWalker(piece, NodeFilter.SHOW_TEXT)
      let at = STARTS[i] ?? 0
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node instanceof Text) {
          runs.push({ node, at })
          at += node.length
        }
      }
      return runs
    }
  )
}

export function Listening({
  player,
  start,
  main,
}: {
  player: SpeechPlayer
  /** The page's own button that starts the reading. */
  start: HTMLButtonElement
  main: HTMLElement
}) {
  const state = useSyncExternalStore(player.subscribe, player.getSnapshot)
  const chosen = useSettings()
  const [following, setFollowing] = useState(true)
  const view = useRef<HTMLElement | null>(main)
  const bar = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const layer = useRef<ReadingHandle>(null)
  const reading = state.status === "playing" || state.status === "paused"
  // That the recording did not arrive is said until this is set.
  const [told, setTold] = useState(false)
  const open = reading || state.pending || (state.status === "error" && !told)

  function read(span?: Span) {
    setFollowing(true)
    setTold(false)
    player.read(SPOKEN, span)
  }

  function toggle() {
    if (state.status === "playing") {
      player.pause()
    } else if (state.status === "paused") {
      player.resume()
    } else if (!state.pending) {
      read()
    }
  }

  function follow() {
    setFollowing(true)
    layer.current?.showReading()
  }

  const listen = useEffectEvent(() => read())
  useEffect(() => {
    const press = () => listen()
    start.addEventListener("click", press)
    start.classList.remove("invisible", "opacity-0")
    return () => start.removeEventListener("click", press)
  }, [start])

  // While the page is read the bar has the focus, so that Space works it
  // rather than the button that started it, which has it back afterwards.
  useEffect(() => {
    if (!open) {
      return undefined
    }
    const shown = frame.current
    shown?.focus({ preventScroll: true })
    document.documentElement.toggleAttribute("data-listening", true)
    return () => {
      document.documentElement.toggleAttribute("data-listening", false)
      const focused = document.activeElement
      if (focused === document.body || shown?.contains(focused) === true) {
        start.focus({ preventScroll: true })
      }
    }
  }, [open, start])

  useEffect(() => {
    if (state.status !== "error") {
      return undefined
    }
    const timer = setTimeout(() => setTold(true), FAILURE_SHOWN)
    return () => clearTimeout(timer)
  }, [state.status])

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      !open ||
      inPopup(event.target) ||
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
    pressReadingKey(event, {
      reading,
      speed: state.speed,
      onToggle: toggle,
      onStep: (direction) => player.step(direction),
      onFollow: follow,
      onSpeed: (speed) => player.setSpeed(speed),
    })
  })
  useEffect(() => {
    // A page left while it is read is silent when the browser brings it back.
    const leave = () => player.leave()
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("pagehide", leave)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("pagehide", leave)
    }
  }, [player])

  return (
    <>
      <ReadingLayer
        view={view}
        text={TEXT}
        runsOf={runsOf}
        onPage={ON_PAGE}
        player={player}
        shown={open}
        reading={reading}
        following={following && chosen.follow}
        lit={{ word: chosen.highlightWord, sentence: chosen.highlightSentence }}
        onScrollAway={() => setFollowing(false)}
        handle={layer}
        bar={bar}
        onRead={read}
      />
      {open && (
        <section
          ref={frame}
          aria-label="Player"
          tabIndex={-1}
          // All below the page's header, for the pill of a phone to move in.
          className="pointer-events-none fixed inset-x-0 top-14 bottom-0 z-50 outline-none"
        >
          <PlayerBar
            ref={bar}
            state={state}
            hasText
            following={following || !chosen.follow}
            resumes={false}
            notice={null}
            floating
            onToggle={toggle}
            onStop={() => player.stop()}
            onStep={(direction) => player.step(direction)}
            onSpeed={(speed) => player.setSpeed(speed)}
            onFollow={follow}
          />
        </section>
      )}
    </>
  )
}
