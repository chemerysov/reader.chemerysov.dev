import { cn } from "cn"
import {
  Check,
  CircleHelp,
  FilePlus2,
  PanelLeft,
  Pencil,
  Settings as SettingsIcon,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react"

import { Keys } from "@/components/keys"
import { LanguageHint } from "@/components/language-hint"
import { LibrarySheet } from "@/components/library-sheet"
import { Logo } from "@/components/logo"
import { PlayerBar } from "@/components/player-bar"
import { SettingsPage } from "@/components/settings-page"
import { ShortcutsDialog } from "@/components/shortcuts-dialog"
import { TextView, type TextViewHandle } from "@/components/text-view"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { VoicePicker } from "@/components/voice-picker"
import { VoiceStatus } from "@/components/voice-status"
import { toDocument } from "@/lib/document"
import { hasModifier, type Shortcut, shortcuts } from "@/lib/keyboard"
import { keepPosition, keepText, openEntry, openText } from "@/lib/library"
import { navigate, useRoute } from "@/lib/router"
import type { Span } from "@/lib/segments"
import { useSettings } from "@/lib/settings"
import { textSizes, zoomed } from "@/lib/text-size"
import type { Language } from "@/speech/languages"
import { speeds } from "@/speech/speed"
import { useSpeechPlayer } from "@/speech/use-speech-player"

// The text field and the view of the text sit in the same place with the
// same type, so that the text does not move when one gives way to the other.
// The column is measured in the text's own size, so that it keeps its length
// of line as the text is zoomed; iOS zooms into a field with text under 16px,
// so there it is never smaller.
const TEXT =
  "size-full px-[max(1.5rem,calc((100%-45em)/2))] pt-12 pb-36 text-(length:--text-size) leading-[1.8667] outline-none [@supports(-webkit-touch-callout:none)]:text-[max(16px,var(--text-size))]"

// A text is kept once the reader has stopped typing for this long.
const KEEP_AFTER = 600
// The opening of a text that a voice reads as a sample.
const EXCERPT = 180
// What is told from the start of a text: its language.
const SAMPLE = 4000

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLInputElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

// A control that Space or an arrow key works by itself.
function isControl(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest("button, a, select, [role='combobox'], [role='switch']") !==
      null
  )
}

export function App() {
  const route = useRoute()
  const chosen = useSettings()
  const { state, player } = useSpeechPlayer()
  const [text, setText] = useState("")
  // The entry of the library the text is kept as, once it is.
  const [entry, setEntry] = useState<number | null>(null)
  // Where in the spoken text the last reading stopped; the next goes on
  // from there.
  const [position, setPosition] = useState(0)
  // The text is written in the field and read in the view: pasting into the
  // empty field, leaving it, Done editing or reading shows the view, and Edit
  // the field.
  const [editing, setEditing] = useState(true)
  const [textSize, setTextSize] = useState(textSizes.saved)
  const hasText = text.trim() !== ""
  const showView = !editing && hasText
  // Built only while it is shown, so that typing in a long text parses nothing.
  const textDocument = showView ? toDocument(text) : null
  const reading =
    !state.sample && (state.status === "playing" || state.status === "paused")
  const field = useRef<HTMLTextAreaElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const textView = useRef<TextViewHandle>(null)
  // The view keeps what is being read in sight until the reader scrolls by
  // hand, and again from Follow reading or the next reading.
  const [following, setFollowing] = useState(true)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  // The voices, open on a language when one was asked for.
  const [voices, setVoices] = useState<{ language: Language | null } | null>(
    null
  )
  // The language the text was found to be in, and the one whose note the
  // reader has closed.
  const [detected, setDetected] = useState<{
    sample: string
    language: Language
  } | null>(null)
  const [dismissed, setDismissed] = useState<Language | null>(null)
  const scrolled = useRef({ top: 0, share: 0 })
  const pasting = useRef(false)
  const focusShown = useRef(false)

  // Whichever of the two is shown continues from where the other was: at the
  // same place for plain text, which looks the same in both, and the same
  // share of the way down for Markdown, which is rendered in one. Edit and
  // Done editing focus the one they show at once, while the tap that asked is
  // still being handled, which iOS needs to raise the keyboard.
  const restoreScroll = useEffectEvent((shown: HTMLElement) => {
    shown.scrollTop = toDocument(text).markdown
      ? scrolled.current.share * (shown.scrollHeight - shown.clientHeight)
      : scrolled.current.top
  })
  useLayoutEffect(() => {
    const shown = showView ? view.current : field.current
    if (shown !== null) {
      restoreScroll(shown)
      if (focusShown.current) {
        shown.focus({ preventScroll: true })
      }
    }
    focusShown.current = false
  }, [showView])

  // The text that was open comes back with the page.
  useEffect(() => {
    const id = openEntry.get()
    if (id === null) {
      return
    }
    void openText(id)
      .then((kept) => {
        if (kept !== null) {
          setText((typed) => (typed === "" ? kept.text : typed))
          setEntry(id)
          setPosition(kept.position)
          setEditing(false)
        }
      })
      // A browser that keeps no database has nothing to bring back.
      .catch(() => undefined)
  }, [])

  // A text is kept in the library a moment after its last change. One at a
  // time, so that a new text is not kept twice.
  const keeping = useRef<Promise<unknown>>(Promise.resolve())
  const keep = useEffectEvent((typed: string) => {
    keeping.current = keeping.current
      .then(() => keepText(entry, typed))
      .then((id) => {
        setEntry(id)
        openEntry.set(id)
      })
      .catch(() => undefined)
  })
  useEffect(() => {
    if (!chosen.keepTexts || !hasText) {
      return undefined
    }
    const timer = setTimeout(() => keep(text), KEEP_AFTER)
    return () => clearTimeout(timer)
  }, [text, hasText, chosen.keepTexts])

  // The language of the text, told by the worker from its opening.
  const sample = text.slice(0, SAMPLE)
  useEffect(() => {
    if (sample.trim() === "") {
      return undefined
    }
    let wanted = true
    const timer = setTimeout(() => {
      void player.detect(sample).then((found) => {
        if (wanted) {
          setDetected({ sample, language: found })
        }
      })
    }, KEEP_AFTER)
    return () => {
      wanted = false
      clearTimeout(timer)
    }
  }, [sample, player])
  const language =
    chosen.language !== "auto"
      ? chosen.language
      : detected?.sample === sample
        ? detected.language
        : null

  // How far the reading has come is noted sentence by sentence, as the player
  // moves on, and a reading that ran to its end starts over the next time.
  const noted = useRef({ place: -1, finished: false })
  const note = useEffectEvent(() => {
    const now = player.getSnapshot()
    const reads =
      !now.sample && (now.status === "playing" || now.status === "paused")
    const place = reads ? (player.place() ?? -1) : -1
    const finished = now.finished && !now.sample
    const before = noted.current
    noted.current = { place, finished }
    const ended = finished && !before.finished
    if (!ended && (place === -1 || place === before.place)) {
      return
    }
    const length = Math.max(1, toDocument(text).spoken.length)
    setPosition(ended ? 0 : place)
    if (entry !== null && chosen.keepTexts) {
      void keepPosition(
        entry,
        ended ? 0 : place,
        ended ? 1 : place / length
      ).catch(() => undefined)
    }
  })
  useEffect(() => player.subscribe(note), [player])

  function change(next: string) {
    // What was read stays read while the text before it stays the same.
    if (next.slice(0, position) !== text.slice(0, position)) {
      setPosition(0)
    }
    // A field emptied starts a new text: what was kept stays as it was.
    if (next === "") {
      setEntry(null)
      openEntry.set(null)
    }
    setText(next)
  }

  function read(span?: Span) {
    const { spoken } = toDocument(text)
    setEditing(false)
    setFollowing(true)
    player.read(
      spoken,
      span ??
        (position > 0 && position < spoken.length
          ? { start: position, end: spoken.length }
          : undefined)
    )
  }

  function follow() {
    setFollowing(true)
    textView.current?.showReading()
  }

  function toggle() {
    if (reading) {
      if (state.status === "playing") {
        player.pause()
      } else {
        player.resume()
      }
    } else if (hasText && !state.pending) {
      read()
    }
  }

  function edit() {
    player.stop()
    focusShown.current = true
    setEditing(true)
  }

  function done() {
    if (editing && hasText) {
      focusShown.current = true
      setEditing(false)
    }
  }

  /** Puts another text in the reader, kept as `id` or not yet kept. */
  function show(next: string, id: number | null, place: number) {
    player.stop()
    scrolled.current = { top: 0, share: 0 }
    setText(next)
    setEntry(id)
    openEntry.set(id)
    setPosition(place)
    setDismissed(null)
    focusShown.current = true
    setEditing(next.trim() === "")
    setLibraryOpen(false)
    navigate("reader")
  }

  function open(id: number) {
    void openText(id).then((kept) => {
      if (kept !== null) {
        show(kept.text, id, kept.position)
      }
    })
  }

  function zoom(direction: 1 | -1) {
    const size = zoomed(textSize, direction)
    if (size !== null) {
      resize(size)
    }
  }

  function resize(size: number) {
    textSizes.save(size)
    setTextSize(size)
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    // Keys pressed in a dialog or a menu are its own: Escape closes it, and a
    // letter in a menu moves to an item.
    if (
      event.target instanceof Element &&
      event.target.closest(
        '[role="dialog"], [role="menu"], [role="listbox"]'
      ) !== null
    ) {
      return
    }
    if (event.key === "Enter" && hasModifier(event)) {
      event.preventDefault()
      toggle()
      return
    }
    if (event.key === "Escape") {
      if (route === "settings") {
        navigate("reader")
      } else {
        player.stop()
      }
      return
    }
    // Single keys act only where they type nothing.
    if (
      isEditable(event.target) ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    ) {
      return
    }
    const act = (action: () => void) => {
      event.preventDefault()
      action()
    }
    switch (event.key) {
      case " ":
        if (!isControl(event.target)) {
          act(toggle)
        }
        return
      case "ArrowLeft":
      case "ArrowRight":
        if (reading && !isControl(event.target)) {
          act(() => player.step(event.key === "ArrowLeft" ? -1 : 1))
        }
        return
      case ">":
      case "<":
        act(() =>
          player.setSpeed(speeds.next(state.speed, event.key === ">" ? 1 : -1))
        )
        return
      case "=":
      case "+":
      case "-":
        act(() => zoom(event.key === "-" ? -1 : 1))
        return
      case "?":
        act(() => setShortcutsOpen(true))
        return
    }
    switch (event.key.toLowerCase()) {
      case "e":
        if (showView && route === "reader") {
          act(edit)
        }
        return
      case "f":
        if (reading) {
          act(follow)
        }
        return
      case "n":
        act(() => show("", null, 0))
        return
      case "l":
        act(() => setLibraryOpen(true))
        return
      case "v":
        act(() => setVoices({ language: null }))
        return
      case "s":
        act(() => navigate(route === "settings" ? "reader" : "settings"))
        return
    }
  })

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  const keepScroll = ({ currentTarget }: { currentTarget: HTMLElement }) => {
    const room = currentTarget.scrollHeight - currentTarget.clientHeight
    scrolled.current = {
      top: currentTarget.scrollTop,
      share: room > 0 ? currentTarget.scrollTop / room : 0,
    }
  }

  return (
    <TooltipProvider>
      <div className="flex h-screen flex-col supports-[height:1svh]:h-svh">
        <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-3">
          <div className="flex items-center gap-1">
            <HeaderButton
              label="Library"
              shortcut={shortcuts.library}
              onClick={() => setLibraryOpen(true)}
            >
              <PanelLeft aria-hidden="true" />
            </HeaderButton>
            <a
              href="/"
              className="flex items-center gap-2 rounded-md px-1 py-0.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <Logo />
              Reader
            </a>
          </div>
          <div className="flex items-center gap-1">
            <HeaderButton
              label="New text"
              shortcut={shortcuts.newText}
              hidden={!hasText}
              onClick={() => show("", null, 0)}
            >
              <FilePlus2 aria-hidden="true" />
            </HeaderButton>
            {/* Edit and Done editing share a place, kept while the field is
                empty, so that nothing moves. */}
            {showView ? (
              <HeaderButton
                key="edit"
                label="Edit text"
                shortcut={shortcuts.edit}
                hidden={route !== "reader"}
                onClick={edit}
              >
                <Pencil aria-hidden="true" />
              </HeaderButton>
            ) : (
              <HeaderButton
                key="done"
                label="Done editing"
                shortcut={shortcuts.done}
                hidden={!hasText || route !== "reader"}
                onClick={done}
              >
                <Check aria-hidden="true" />
              </HeaderButton>
            )}
            <VoiceStatus
              state={state}
              onOpen={() => setVoices({ language: null })}
            />
            {/* A phone has them in the settings, and no room here. */}
            <div className="flex items-center gap-1 max-sm:hidden">
              <HeaderButton
                label="Smaller text"
                shortcut={shortcuts.smaller}
                disabled={zoomed(textSize, -1) === null}
                onClick={() => zoom(-1)}
              >
                <ZoomOut aria-hidden="true" />
              </HeaderButton>
              <HeaderButton
                label="Larger text"
                shortcut={shortcuts.larger}
                disabled={zoomed(textSize, 1) === null}
                onClick={() => zoom(1)}
              >
                <ZoomIn aria-hidden="true" />
              </HeaderButton>
            </div>
            <HeaderButton
              label={route === "settings" ? "Back to the text" : "Settings"}
              shortcut={shortcuts.settings}
              onClick={() =>
                navigate(route === "settings" ? "reader" : "settings")
              }
              pressed={route === "settings"}
            >
              <SettingsIcon aria-hidden="true" />
            </HeaderButton>
            {/* Touch screens have no keys to press. */}
            <div className="pointer-coarse:hidden">
              <HeaderButton
                label="Keyboard shortcuts"
                shortcut={shortcuts.help}
                onClick={() => setShortcutsOpen(true)}
              >
                <CircleHelp aria-hidden="true" />
              </HeaderButton>
            </div>
          </div>
        </header>
        {route === "settings" && (
          <main className="min-h-0 flex-1">
            <SettingsPage
              player={player}
              state={state}
              textSize={textSize}
              onTextSize={resize}
              onVoices={(wanted) => setVoices({ language: wanted })}
            />
          </main>
        )}
        {/* A file dropped anywhere on the text is opened; the library's Open
            a file does the same for the keyboard. */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <main
          hidden={route !== "reader"}
          className={cn(
            "relative min-h-0 flex-1",
            chosen.typeface === "serif" && "font-serif"
          )}
          // Set through the CSSOM, which the content policy allows.
          style={{ "--text-size": `${textSize}px` }}
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes("Files")) {
              event.preventDefault()
            }
          }}
          onDrop={(event) => {
            const dropped = event.dataTransfer.files[0]
            if (dropped !== undefined) {
              event.preventDefault()
              void dropped.text().then((dragged) => show(dragged, null, 0))
            }
          }}
        >
          <textarea
            ref={field}
            hidden={showView}
            value={text}
            onPaste={() => {
              pasting.current = !hasText
            }}
            onChange={(event) => {
              change(event.target.value)
              // Text pasted into the empty field is shown to be read at once.
              if (pasting.current && event.target.value.trim() !== "") {
                setEditing(false)
              }
              pasting.current = false
            }}
            onBlur={() => {
              // Not when the window itself lost focus, as on switching apps.
              setTimeout(() => {
                if (document.hasFocus() && field.current?.value.trim()) {
                  setEditing(false)
                }
              })
            }}
            onKeyDown={(event) => {
              // Here rather than with the other keys: an open tooltip takes
              // Escape before it reaches the window.
              if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                done()
              }
            }}
            onScroll={keepScroll}
            placeholder="Paste text to read aloud"
            aria-label="Text to read aloud"
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- The page exists to take pasted text.
            autoFocus
            className={cn(
              TEXT,
              "resize-none bg-transparent placeholder:text-muted-foreground/70"
            )}
          />
          <TextView
            ref={view}
            handle={textView}
            bar={bar}
            following={following && chosen.follow}
            lit={{
              word: chosen.highlightWord,
              sentence: chosen.highlightSentence,
            }}
            onScrollAway={() => setFollowing(false)}
            shown={showView}
            reading={reading}
            textDocument={textDocument}
            player={player}
            onScroll={keepScroll}
            onRead={read}
            className={cn(
              TEXT,
              "cursor-pointer overflow-y-auto wrap-break-word"
            )}
          />
          <PlayerBar
            ref={bar}
            state={state}
            following={following || !chosen.follow}
            resumes={position > 0}
            notice={
              hasText &&
              language !== null &&
              language !== dismissed && (
                <LanguageHint
                  language={language}
                  onVoices={() => setVoices({ language })}
                  onDismiss={() => setDismissed(language)}
                />
              )
            }
            onFollow={follow}
            hasText={hasText}
            onToggle={toggle}
            onStop={() => player.stop()}
            onStep={(direction) => player.step(direction)}
            onSpeed={(speed) => player.setSpeed(speed)}
          />
        </main>
        <footer className="flex h-7 shrink-0 items-center justify-between gap-4 border-t px-4 text-[11px] text-muted-foreground">
          {/* New tabs, so that the text pasted here stays. */}
          <a
            href="https://chemerysov.dev"
            target="_blank"
            rel="noreferrer"
            className="hover:text-foreground"
          >
            Created by Andrii Chemerysov
          </a>
          <nav className="flex gap-4">
            <a
              href="/voices/"
              target="_blank"
              rel="noreferrer"
              className="hover:text-foreground"
            >
              Voices
            </a>
            <a
              href="/legal/"
              target="_blank"
              rel="noreferrer"
              className="hover:text-foreground"
            >
              Privacy and terms
            </a>
          </nav>
        </footer>
      </div>
      <LibrarySheet
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        current={entry}
        onOpen={open}
        onNew={() => show("", null, 0)}
        onImport={(imported) => show(imported, null, 0)}
        onRemoved={() => show("", null, 0)}
      />
      <VoicePicker
        open={voices !== null}
        onOpenChange={(wanted) => {
          if (!wanted) {
            if (state.sample) {
              player.stop()
            }
            setVoices(null)
          }
        }}
        player={player}
        state={state}
        language={voices?.language ?? language}
        excerpt={
          hasText && voices?.language == null
            ? toDocument(text).spoken.slice(0, EXCERPT)
            : ""
        }
      />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </TooltipProvider>
  )
}

type HeaderButtonProps = {
  label: string
  shortcut?: Shortcut
  disabled?: boolean
  /** Not seen and not reached, though it keeps its place. */
  hidden?: boolean
  /** Shown as switched on. */
  pressed?: boolean
  onClick: () => void
  children: ReactNode
}

function HeaderButton({
  label,
  shortcut,
  disabled,
  hidden,
  pressed,
  onClick,
  children,
}: HeaderButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            {...(shortcut !== undefined && {
              "aria-keyshortcuts": shortcut.aria,
            })}
            {...(pressed !== undefined && { "aria-pressed": pressed })}
            disabled={disabled ?? false}
            onClick={onClick}
            className={cn(
              hidden === true && "invisible",
              pressed === true && "bg-muted text-foreground"
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {label}
        {shortcut !== undefined && <Keys shortcut={shortcut} />}
      </TooltipContent>
    </Tooltip>
  )
}

declare module "react" {
  interface CSSProperties {
    /** The size of the text, which the reader zooms. */
    "--text-size"?: string
  }
}
