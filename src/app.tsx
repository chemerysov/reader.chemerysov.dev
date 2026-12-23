import { cn } from "cn"
import {
  Check,
  LoaderCircle,
  Pencil,
  Plus,
  Settings as SettingsIcon,
} from "lucide-react"
import {
  type DragEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { flushSync } from "react-dom"

import { AppearanceMenu } from "@/components/appearance-menu"
import { Keys } from "@/components/keys"
import { LanguageHint } from "@/components/language-hint"
import { type LibraryHandle, LibraryPage } from "@/components/library-page"
import { Logo } from "@/components/logo"
import { PageMenu } from "@/components/page-menu"
import { type PdfHandle, PdfView } from "@/components/pdf-view"
import { PlayerBar } from "@/components/player-bar"
import { SettingsPage } from "@/components/settings-page"
import { ShortcutsDialog } from "@/components/shortcuts-dialog"
import type { ReadingHandle } from "@/components/reading-layer"
import { TextView } from "@/components/text-view"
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
import {
  hasModifier,
  inPopup,
  isEditable,
  keyOf,
  pressReadingKey,
  type Shortcut,
  shortcuts,
} from "@/lib/keyboard"
import {
  keepPdf,
  keepPosition,
  keepText,
  openText,
  titleOf,
  touch,
} from "@/lib/library"
import { hrefOf, navigate, type Route, useRoute } from "@/lib/router"
import type { Span } from "@/lib/segments"
import { type Settings, useSettings } from "@/lib/settings"
import { pageZooms, textSizes, zoomed } from "@/lib/text-size"
import { PdfDocument } from "@/pdf/document"
import { openPdf, type Pdf, PdfError } from "@/pdf/engine"
import { baseOf, pageOf, type Reads } from "@/pdf/types"
import { usesLayoutModel, useVision, vision } from "@/pdf/vision"
import type { Language } from "@/speech/languages"
import { useSpeechPlayer } from "@/speech/use-speech-player"

// The text field and the view of the text sit in the same place with the
// same type, so that the text does not move when one gives way to the other.
// The column is measured in the text's own size, so that it keeps its length
// of line as the text is zoomed; iOS zooms into a field with text under 16px,
// so there it is never smaller.
const TEXT =
  "size-full px-[max(1.5rem,calc((100%-45em)/2))] pt-12 pb-40 text-(length:--text-size) leading-[1.8667] outline-none [@supports(-webkit-touch-callout:none)]:text-[max(16px,var(--text-size))]"

// A text is kept once the reader has stopped typing for this long.
const KEEP_AFTER = 600
// The opening of a text that a voice reads as a sample.
const EXCERPT = 180
// What is told from the start of a text: its language.
const SAMPLE = 4000

/** What of a PDF is read beside its running text, as the reader set it. */
const readsOf = (chosen: Settings): Reads => ({
  captions: chosen.readCaptions,
  footnotes: chosen.readFootnotes,
  tables: chosen.readTables,
  references: chosen.readReferences,
})

/** Whether a file is a PDF, by how it starts when its name does not say. */
async function isPdf(file: File): Promise<boolean> {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    return true
  }
  return (await file.slice(0, 5).text()) === "%PDF-"
}

const NEVER = () => () => undefined

/** Opens a kept text, which also lists it first in the library. */
function openKept(id: number) {
  void touch(id).catch(() => undefined)
  navigate({ view: "text", id })
}

export function App() {
  const route = useRoute()
  const chosen = useSettings()
  const { state, player } = useSpeechPlayer()
  const [text, setText] = useState("")
  // A PDF that is open in place of a text, and the page in sight.
  const [pdf, setPdf] = useState<{ doc: PdfDocument; title: string } | null>(
    null
  )
  const [page, setPage] = useState(0)
  const [pageZoom, setPageZoom] = useState(pageZooms.saved)
  const [pagesOpen, setPagesOpen] = useState(false)
  // A file is being opened, or why the last one could not be.
  const [opening, setOpening] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // The entry of the library the text is kept as, once it is. Also at hand
  // at once, for what happens before the page is drawn again.
  const [entry, setEntryState] = useState<number | null>(null)
  const kept = useRef<number | null>(null)
  const setEntry = (id: number | null) => {
    kept.current = id
    setEntryState(id)
  }
  // Where in the spoken text the last reading stopped; the next goes on
  // from there.
  const [position, setPosition] = useState(0)
  // The text is written in the field and read in the view: pasting into the
  // empty field, leaving it, Done editing or reading shows the view, and Edit
  // the field.
  const [editing, setEditing] = useState(true)
  const [textSize, setTextSize] = useState(textSizes.saved)
  const hasText = pdf !== null || text.trim() !== ""
  const showView = pdf === null && !editing && hasText
  const here = route.view === "text"
  // The address names a kept text that is still being fetched.
  const fetching = route.view === "text" && route.id !== entry
  // Follows the PDF as its pages are made into text.
  useSyncExternalStore(
    pdf?.doc.subscribe ?? NEVER,
    pdf?.doc.getSnapshot ?? (() => 0)
  )
  const seeing = useVision()
  // Built only while it is shown, so that typing in a long text parses nothing.
  const textDocument = showView ? toDocument(text) : null
  const reading =
    !state.sample && (state.status === "playing" || state.status === "paused")
  const field = useRef<HTMLTextAreaElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const textView = useRef<ReadingHandle>(null)
  const pdfView = useRef<HTMLDivElement>(null)
  const pdfHandle = useRef<PdfHandle>(null)
  const libraryHandle = useRef<LibraryHandle>(null)
  // How many times another text was put in the reader.
  const puts = useRef(0)
  // The PDF that is open, at hand for whatever closes it.
  const openDoc = useRef<PdfDocument | null>(null)
  // The view keeps what is being read in sight until the reader scrolls by
  // hand, and again from Follow reading or the next reading.
  const [following, setFollowing] = useState(true)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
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

  /** Puts another text in the reader, kept as `id` or not yet kept. */
  function put(next: string, id: number | null, place: number) {
    puts.current++
    player.stop()
    openDoc.current?.close()
    openDoc.current = null
    setPdf(null)
    scrolled.current = { top: 0, share: 0 }
    setText(next)
    setEntry(id)
    setPosition(place)
    setDismissed(null)
    setProblem(null)
    focusShown.current = true
    setEditing(next.trim() === "")
  }

  /** Puts a PDF in the reader. */
  async function putPdf(
    opened: Pdf,
    title: string,
    id: number | null,
    place: number
  ) {
    const first = await opened.size(0)
    put("", id, place)
    setEditing(false)
    setPage(Math.min(pageOf(place), opened.pages - 1))
    const doc = new PdfDocument(opened, first, {
      id,
      reads: readsOf(chosen),
      vision: () => vision,
      layout: usesLayoutModel(chosen.pageLayout),
    })
    openDoc.current = doc
    setPdf({ doc, title })
  }

  // The address says which text is open: a kept one is fetched when the
  // address comes to name it, and the address of a new one starts empty.
  const openNamed = useEffectEvent((named: Route) => {
    if (named.view !== "text" || named.id === kept.current) {
      return
    }
    const { id } = named
    if (id === null) {
      put("", null, 0)
      return
    }
    // Known at once, so that it is asked for only once.
    kept.current = id
    setOpening(true)
    void openText(id)
      .then(async (found) => {
        if (kept.current !== id) {
          return
        }
        if (found === null) {
          throw new Error("Gone.")
        }
        if (found.kind === "pdf") {
          await putPdf(
            await openPdf(found.file),
            found.title,
            id,
            found.position
          )
        } else {
          put(found.text, id, found.position)
        }
      })
      // A text that is gone, or a browser that keeps no database.
      .catch(() => {
        if (kept.current === id) {
          put("", null, 0)
          navigate({ view: "library" }, true)
        }
      })
      .finally(() => setOpening(false))
  })
  useEffect(() => {
    // The address is outside React, and what it names is opened as it
    // changes.
    // oxlint-disable-next-line react/set-state-in-effect
    openNamed(route)
  }, [route])

  // A text is kept in the library a moment after its last change. One at a
  // time, so that a new text is not kept twice.
  const keeping = useRef<Promise<unknown>>(Promise.resolve())
  const keep = useEffectEvent((typed: string) => {
    const during = puts.current
    keeping.current = keeping.current
      .then(() => keepText(kept.current, typed))
      .then((id) => {
        // Not if another text was opened meanwhile.
        if (puts.current !== during) {
          return
        }
        // Known before its address is, so that the address is never that
        // of a text still to be fetched.
        flushSync(() => setEntry(id))
        // A new text gets its address once it is kept.
        if (location.pathname === hrefOf({ view: "text", id: null })) {
          navigate({ view: "text", id }, true)
        }
      })
      .catch(() => undefined)
  })
  const isText = pdf === null && text.trim() !== ""
  useEffect(() => {
    if (!chosen.keepTexts || !isText) {
      return undefined
    }
    const timer = setTimeout(() => keep(text), KEEP_AFTER)
    return () => clearTimeout(timer)
  }, [text, isText, chosen.keepTexts])

  // How a PDF is read follows the settings. A reading under way is of the
  // pages as they were, so it ends.
  const { readCaptions, readFootnotes, readTables, readReferences } = chosen
  const layoutModel = usesLayoutModel(chosen.pageLayout)
  const applied = useRef<PdfDocument | null>(null)
  useEffect(() => {
    const doc = pdf?.doc ?? null
    // A PDF just opened was opened with the settings as they are.
    if (doc !== null && applied.current === doc) {
      player.stop()
      doc.setReads({
        captions: readCaptions,
        footnotes: readFootnotes,
        tables: readTables,
        references: readReferences,
      })
      doc.setLayout(layoutModel)
    }
    applied.current = doc
  }, [
    pdf,
    player,
    readCaptions,
    readFootnotes,
    readTables,
    readReferences,
    layoutModel,
  ])

  // The language of the text, told by the worker from its opening; of a PDF,
  // from the page in sight.
  const spokenNow = pdf === null ? null : (pdf.doc.text(page)?.spoken ?? "")
  const sample = (spokenNow ?? text).slice(0, SAMPLE)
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
    let share: number
    if (pdf === null) {
      share = place / Math.max(1, toDocument(text).spoken.length)
    } else {
      const at = pageOf(place)
      const length = pdf.doc.text(at)?.spoken.length ?? 0
      share =
        (at + (length > 0 ? (place - baseOf(at)) / length : 0)) / pdf.doc.pages
    }
    setPosition(ended ? 0 : place)
    if (entry !== null && chosen.keepTexts) {
      void keepPosition(
        entry,
        ended ? 0 : place,
        ended ? 1 : Math.min(1, share)
      ).catch(() => undefined)
    }
  })
  useEffect(() => player.subscribe(note), [player])

  // Nothing is heard away from the text: the library and the settings pause
  // the reading, and so does leaving the page, which a browser may keep and
  // bring back as it was.
  useEffect(() => {
    if (!here) {
      player.leave()
    }
  }, [here, player])
  useEffect(() => {
    const leave = () => player.leave()
    window.addEventListener("pagehide", leave)
    return () => window.removeEventListener("pagehide", leave)
  }, [player])

  function change(next: string) {
    // What was read stays read while the text before it stays the same.
    if (next.slice(0, position) !== text.slice(0, position)) {
      setPosition(0)
    }
    // A field emptied starts a new text: what was kept stays as it was.
    if (next === "") {
      setEntry(null)
      navigate({ view: "text", id: null }, true)
    }
    setText(next)
  }

  // A reading of a PDF was asked for, and its page is still being made
  // into text.
  const [starting, setStarting] = useState(false)

  function read(span?: Span) {
    if (pdf !== null) {
      // The page read from may still be on its way; audio may start only
      // from this press.
      player.unlock()
      setFollowing(true)
      setStarting(true)
      const { doc } = pdf
      void doc
        .read(
          player,
          span?.start ?? (position > 0 ? position : baseOf(page)),
          span !== undefined && span.end < doc.end ? span.end : undefined
        )
        .catch(() => undefined)
        .finally(() => setStarting(false))
      return
    }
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
    ;(pdf === null ? textView : pdfHandle).current?.showReading()
  }

  function toggle() {
    if (reading) {
      if (state.status === "playing") {
        player.pause()
      } else {
        player.resume()
      }
    } else if (hasText && !state.pending && !starting) {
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

  /** Shows another text in the reader, at its address. */
  function show(next: string, id: number | null, place: number) {
    put(next, id, place)
    navigate({ view: "text", id })
  }

  /** Opens a file the reader picked or dropped: a PDF, or text. */
  async function openFile(file: File) {
    setProblem(null)
    if (!(await isPdf(file))) {
      show(await file.text(), null, 0)
      return
    }
    setOpening(true)
    try {
      const opened = await openPdf(file)
      const title =
        opened.title ?? (file.name.replace(/\.pdf$/i, "") || "Untitled")
      // Kept first, so that its pages are kept with it as they are read.
      const id = chosen.keepTexts
        ? await keepPdf(file, title, opened.pages).catch(() => null)
        : null
      await putPdf(opened, title, id, 0)
      navigate({ view: "text", id })
    } catch (error) {
      setProblem(
        error instanceof PdfError
          ? error.message
          : "This file could not be opened."
      )
      navigate({ view: "library" })
    } finally {
      setOpening(false)
    }
  }

  /** Back to what is open, or to the library when nothing is. */
  function back() {
    navigate(hasText ? { view: "text", id: entry } : { view: "library" })
  }

  function zoom(direction: 1 | -1) {
    if (pdf !== null) {
      const next = pageZooms.next(pageZoom, direction)
      pageZooms.save(next)
      setPageZoom(next)
      return
    }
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
    if (inPopup(event.target)) {
      return
    }
    if (event.key === "Enter" && hasModifier(event) && here) {
      event.preventDefault()
      toggle()
      return
    }
    if (event.key === "Escape") {
      if (here) {
        player.stop()
      } else if (hasText || route.view === "settings") {
        back()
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
    // Only the text itself is read, paused and stepped through; the speed is
    // also in the settings.
    if (
      pressReadingKey(event, {
        reading: reading && here,
        speed: state.speed,
        onToggle: here ? toggle : null,
        onStep: (direction) => player.step(direction),
        onFollow: follow,
        onSpeed: (speed) => player.setSpeed(speed),
      })
    ) {
      return
    }
    const act = (action: () => void) => {
      event.preventDefault()
      action()
    }
    // To a view, or back to the text from it.
    const visit = (to: "library" | "settings") =>
      act(() => (route.view === to ? back() : navigate({ view: to })))
    switch (keyOf(event)) {
      case "=":
      case "+":
        act(() => zoom(1))
        return
      case "-":
        act(() => zoom(-1))
        return
      case "?":
      case "/":
        act(() => setShortcutsOpen(true))
        return
      case "e":
        if (showView && here) {
          act(edit)
        }
        return
      case "n":
        act(() => show("", null, 0))
        return
      case "l":
        visit("library")
        return
      case "o":
        if (route.view === "library") {
          act(() => libraryHandle.current?.pickFile())
        }
        return
      case "g":
        if (pdf !== null && here) {
          act(() => setPagesOpen(true))
        }
        return
      case "v":
        act(() => setVoices({ language: null }))
        return
      case "s":
        visit("settings")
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

  // A file dropped on the text or on the library is opened; the library's
  // Open a file does the same for the keyboard.
  const drop = {
    onDragOver(event: DragEvent) {
      if (event.dataTransfer.types.includes("Files")) {
        event.preventDefault()
      }
    },
    onDrop(event: DragEvent) {
      const dropped = event.dataTransfer.files[0]
      if (dropped !== undefined) {
        event.preventDefault()
        void openFile(dropped)
      }
    },
  }
  // Text pasted over the library is a new text, and a file pasted there is
  // opened.
  const paste = useEffectEvent((event: ClipboardEvent) => {
    if (route.view !== "library" || isEditable(event.target)) {
      return
    }
    const file = event.clipboardData?.files[0]
    const pasted = event.clipboardData?.getData("text/plain") ?? ""
    if (file !== undefined) {
      event.preventDefault()
      void openFile(file)
    } else if (pasted.trim() !== "") {
      event.preventDefault()
      show(pasted, null, 0)
      setEditing(false)
    }
  })
  useEffect(() => {
    document.addEventListener("paste", paste)
    return () => document.removeEventListener("paste", paste)
  }, [])

  // A PDF has the focus once it is open, so that the keyboard scrolls it.
  useEffect(() => {
    if (pdf !== null && here) {
      pdfView.current?.focus({ preventScroll: true })
    }
  }, [pdf, here])

  const title =
    pdf !== null ? pdf.title : hasText ? titleOf(text) || "Untitled" : null
  // The tab is named for the view, or for the text that is open.
  const tab =
    route.view === "library"
      ? "Library"
      : route.view === "settings"
        ? "Settings"
        : title
  // The page a reading of a PDF is on, and what the bar says while a PDF's
  // pages wait for the models that read them.
  const placeRead = reading ? player.place() : null
  const pageRead =
    pdf === null || placeRead === null
      ? undefined
      : { page: pageOf(placeRead), of: pdf.doc.pages }
  const waiting =
    pdf === null
      ? null
      : seeing.status === "loading"
        ? { label: "Downloading page recognition", share: seeing.progress }
        : starting
          ? { label: "Preparing the page", share: null }
          : null
  // A page that is a picture stays unread when its models cannot be had.
  const issue =
    pdf !== null && seeing.error !== null && pdf.doc.text(page) === null
      ? "Could not read the page"
      : null
  useEffect(() => {
    document.title = tab === null ? "Reader" : `${tab} · Reader`
  }, [tab])

  return (
    <TooltipProvider>
      <div className="flex h-screen flex-col supports-[height:1svh]:h-svh">
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3">
          <div className="flex min-w-0 items-center gap-1">
            <Tooltip>
              <TooltipTrigger
                render={
                  // oxlint-disable-next-line jsx-a11y/anchor-has-content, jsx-a11y/control-has-associated-label -- The trigger gives it its content.
                  <a
                    href={hrefOf({ view: "library" })}
                    aria-keyshortcuts={shortcuts.library.aria}
                    aria-current={route.view === "library" ? "page" : undefined}
                    onClick={(event) => {
                      event.preventDefault()
                      navigate({ view: "library" })
                    }}
                    className="flex shrink-0 items-center gap-2 rounded-md px-1.5 py-1 text-sm font-semibold outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/30"
                  />
                }
              >
                <Logo />
                Reader
              </TooltipTrigger>
              <TooltipContent side="bottom">
                Library <Keys shortcut={shortcuts.library} />
              </TooltipContent>
            </Tooltip>
            {/* The text that is open, and the way back to it from the other
                views. A phone has no room for it. */}
            {title !== null && (
              <div className="flex min-w-0 items-center gap-1 text-xs max-sm:hidden">
                <span aria-hidden="true" className="text-muted-foreground/50">
                  /
                </span>
                {here ? (
                  <span className="truncate px-1.5 text-muted-foreground">
                    {title}
                  </span>
                ) : (
                  <a
                    href={hrefOf({ view: "text", id: entry })}
                    onClick={(event) => {
                      event.preventDefault()
                      back()
                    }}
                    className="truncate rounded-md px-1.5 py-1 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
                  >
                    {title}
                  </a>
                )}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <HeaderButton
              label="New text"
              shortcut={shortcuts.newText}
              // The library has a button of its own for it.
              hidden={!hasText || route.view === "library"}
              onClick={() => show("", null, 0)}
            >
              <Plus aria-hidden="true" />
            </HeaderButton>
            {/* Edit and Done editing share a place, kept while the field is
                empty, so that nothing moves. */}
            {pdf !== null ? (
              here && (
                <PageMenu
                  doc={pdf.doc}
                  page={page}
                  open={pagesOpen}
                  onOpenChange={setPagesOpen}
                  onGo={(to) => pdfHandle.current?.goTo(to)}
                  returnTo={pdfView}
                />
              )
            ) : showView ? (
              <HeaderButton
                key="edit"
                label="Edit text"
                shortcut={shortcuts.edit}
                hidden={!here}
                onClick={edit}
              >
                <Pencil aria-hidden="true" />
              </HeaderButton>
            ) : (
              <HeaderButton
                key="done"
                label="Done editing"
                shortcut={shortcuts.done}
                hidden={!hasText || !here}
                onClick={done}
              >
                <Check aria-hidden="true" />
              </HeaderButton>
            )}
            <VoiceStatus
              state={state}
              onOpen={() => setVoices({ language: null })}
            />
            <AppearanceMenu
              textSize={textSize}
              pageZoom={pdf === null ? null : pageZoom}
              onZoom={zoom}
            />
            <HeaderButton
              label={
                route.view !== "settings"
                  ? "Settings"
                  : hasText
                    ? "Back to the text"
                    : "Back to the library"
              }
              shortcut={shortcuts.settings}
              onClick={() =>
                route.view === "settings"
                  ? back()
                  : navigate({ view: "settings" })
              }
              pressed={route.view === "settings"}
            >
              <SettingsIcon aria-hidden="true" />
            </HeaderButton>
          </div>
        </header>
        {route.view === "library" && (
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
          <main className="min-h-0 flex-1" {...drop}>
            <LibraryPage
              current={entry}
              onOpen={openKept}
              onNew={() => show("", null, 0)}
              onFile={(file) => void openFile(file)}
              onRemoved={() => put("", null, 0)}
              problem={problem}
              handle={libraryHandle}
            />
          </main>
        )}
        {route.view === "settings" && (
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
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <main
          hidden={!here}
          className={cn(
            "relative min-h-0 flex-1",
            chosen.typeface === "serif" && "font-serif"
          )}
          // Set through the CSSOM, which the content policy allows.
          style={{ "--text-size": `${textSize}px` }}
          {...drop}
        >
          <textarea
            ref={field}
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
            // A PDF takes its place.
            hidden={showView || pdf !== null}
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
            shown={showView && here}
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
          {pdf !== null && (
            <PdfView
              key={pdf.doc.id ?? "new"}
              ref={pdfView}
              handle={pdfHandle}
              doc={pdf.doc}
              zoom={pageZoom}
              opensAt={position}
              bar={bar}
              following={following && chosen.follow}
              lit={{
                word: chosen.highlightWord,
                sentence: chosen.highlightSentence,
              }}
              onScrollAway={() => setFollowing(false)}
              shown={here}
              reading={reading}
              player={player}
              onScroll={() => undefined}
              onPage={setPage}
              onRead={read}
            />
          )}
          {(opening || fetching) && (
            <p className="absolute inset-0 flex items-center justify-center gap-2 bg-background text-sm text-muted-foreground">
              <LoaderCircle
                className="size-4 animate-spin"
                aria-hidden="true"
              />
              Opening
            </p>
          )}
          <PlayerBar
            ref={bar}
            state={state}
            page={pageRead}
            waiting={waiting}
            issue={issue}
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
        <footer className="flex h-8 shrink-0 items-center justify-between gap-4 border-t px-4 text-[0.6875rem] text-muted-foreground">
          {/* New tabs, so that the text pasted here stays. */}
          <a
            href="https://chemerysov.dev"
            target="_blank"
            rel="noreferrer"
            className="hover:text-foreground"
          >
            Created by Andrii Chemerysov
          </a>
          {/* A phone finds them in the settings. */}
          <nav className="flex gap-4 max-sm:hidden">
            {[
              ["/", "About"],
              ["/voices/", "Voices"],
              ["/legal/", "Privacy and terms"],
            ].map(([href, name]) => (
              <a
                key={href}
                href={href}
                target="_blank"
                rel="noreferrer"
                className="hover:text-foreground"
              >
                {name}
              </a>
            ))}
          </nav>
        </footer>
      </div>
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
            ? (spokenNow ?? toDocument(text).spoken).slice(0, EXCERPT)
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
            size="icon"
            aria-label={label}
            {...(shortcut !== undefined && {
              "aria-keyshortcuts": shortcut.aria,
            })}
            {...(pressed !== undefined && { "aria-pressed": pressed })}
            disabled={disabled ?? false}
            onClick={onClick}
            className={cn(
              "[&_svg:not([class*='size-'])]:size-4",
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
