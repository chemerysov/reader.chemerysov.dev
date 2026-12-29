import { cn } from "cn"
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LoaderCircle,
  Pencil,
  Settings as SettingsIcon,
} from "lucide-react"
import {
  type DragEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { flushSync } from "react-dom"

import { baseOf as sectionBase, BookDocument, sectionOf } from "@/book/document"
import { AddMenu } from "@/components/add-menu"
import { AppearanceMenu } from "@/components/appearance-menu"
import { ContentsMenu } from "@/components/contents-menu"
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
import { saysTheSame, spokenOf, toDocument } from "@/lib/document"
import {
  hasModifier,
  inPopup,
  isEditable,
  keyOf,
  pressReadingKey,
  type Shortcut,
  shortcuts,
} from "@/lib/keyboard"
import type { Section } from "@/import"
import { keepTaken, problemOf, takeFile } from "@/lib/files"
import {
  keepPictures,
  isKept,
  keepPosition,
  keepText,
  keptPicture,
  type PictureFiles,
  openText,
  titleOf,
  touch,
  useFolders,
} from "@/lib/library"
import { Pictures, type PictureSource } from "@/lib/pictures"
import { partedText } from "@/lib/read-text"
import { hasOther, renew } from "@/lib/renewal"
import {
  hrefOf,
  isForHere,
  navigate,
  type Route,
  useLeap,
  useRoute,
} from "@/lib/router"
import type { Span } from "@/lib/segments"
import { type Settings, useSettings } from "@/lib/settings"
import { pageZooms, textSizes, zoomed } from "@/lib/text-size"
import { PdfDocument } from "@/pdf/document"
import { openPdf, type Pdf } from "@/pdf/engine"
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
// How often a tab out of sight looks for a newer version, in milliseconds.
const RENEW_EVERY = 15 * 60_000
// How many times it is tried to take one, while something is still being kept
// or a voice is loading.
const RENEW_TRIES = 6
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
  formulas: chosen.readFormulas,
  charts: chosen.readCharts,
  pictures: chosen.readPictures,
  running: chosen.readRunning,
  marks: chosen.readMarks,
})

const NEVER = () => () => undefined

/** Opens a kept text, which also lists it first in the library. */
function openKept(id: number) {
  void touch(id).catch(() => undefined)
  navigate({ view: "text", id })
}

export function App() {
  const route = useRoute()
  const leapt = useLeap()
  const chosen = useSettings()
  const { state, player } = useSpeechPlayer()
  const [text, setText] = useState("")
  // A PDF that is open in place of a text, and the page in sight.
  const [pdf, setPdf] = useState<{ doc: PdfDocument; title: string } | null>(
    null
  )
  const [page, setPage] = useState(0)
  // A book that is open in place of a text, and the section of it shown.
  const [book, setBook] = useState<{
    doc: BookDocument
    title: string
  } | null>(null)
  const [section, setSection] = useState(0)
  const [pageZoom, setPageZoom] = useState(pageZooms.saved)
  const [pagesOpen, setPagesOpen] = useState(false)
  // The folder of the library in sight, or the one last seen from another
  // view: the way back leads there, and what is new goes in it.
  const [folder, setFolder] = useState<number | null>(null)
  if (route.view === "library" && route.folder !== folder) {
    setFolder(route.folder)
  }
  const shelf: Route = { view: "library", folder }
  const folders = useFolders()
  // A file is being opened, or why the last ones could not be.
  const [opening, setOpening] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  // The entry of the library the text is kept as, once it is. Also at hand
  // at once, for what happens before the page is drawn again.
  const [entry, setEntryState] = useState<number | null>(null)
  const kept = useRef<number | null>(null)
  const setEntry = (id: number | null) => {
    kept.current = id
    setEntryState(id)
  }
  // The pictures of what was just opened from a file, at hand until, and
  // whether or not, they are kept in the library.
  const pictures = useRef<{ files: PictureFiles; kept: boolean }>({
    files: new Map(),
    kept: false,
  })
  const picture = useMemo<PictureSource>(
    () => async (name) =>
      pictures.current.files.get(name) ??
      (entry === null ? null : keptPicture(entry, name).catch(() => null)),
    [entry]
  )
  // Where in the spoken text the last reading stopped; the next goes on
  // from there.
  const [position, setPosition] = useState(0)
  // The text is written in the field and read in the view: pasting into the
  // empty field, leaving it, Done editing or reading shows the view, and Edit
  // the field.
  const [editing, setEditing] = useState(true)
  const [textSize, setTextSize] = useState(textSizes.saved)
  const hasText = pdf !== null || book !== null || text.trim() !== ""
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
  const textDocument = !showView
    ? null
    : book === null
      ? toDocument(text, 0, chosen)
      : toDocument(
          book.doc.sections[section]?.text ?? "",
          sectionBase(section),
          chosen
        )
  // A book's places are places in the whole book. Made anew for each
  // section shown, which is when its words are to be found on the page again.
  const wholeBook = useMemo(
    () =>
      book === null
        ? undefined
        : partedText(book.doc.end, (index) => book.doc.spoken(index)),
    // oxlint-disable-next-line react/memo-dependencies, react-hooks/exhaustive-deps
    [book, section, chosen]
  )
  const reading =
    !state.sample && (state.status === "playing" || state.status === "paused")
  const field = useRef<HTMLTextAreaElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const textView = useRef<ReadingHandle>(null)
  const pdfView = useRef<HTMLDivElement>(null)
  const pdfHandle = useRef<PdfHandle>(null)
  const libraryHandle = useRef<LibraryHandle>(null)
  const picker = useRef<HTMLInputElement>(null)
  // The files are chosen in a window of the system's.
  const picking = useRef(false)
  const pickFiles = () => {
    picking.current = true
    picker.current?.click()
  }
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
    shown.scrollTop = toDocument(text, 0, chosen).markdown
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
    setBook(null)
    pictures.current = { files: new Map(), kept: false }
    scrolled.current = { top: 0, share: 0 }
    setText(next)
    setEntry(id)
    setPosition(place)
    setDismissed(null)
    setProblems([])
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

  /** Puts a book in the reader. */
  function putBook(
    sections: Section[],
    title: string,
    id: number | null,
    place: number
  ) {
    put("", id, place)
    setEditing(false)
    setSection(Math.min(sectionOf(place), sections.length - 1))
    setBook({ doc: new BookDocument(sections, id, chosen), title })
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
        } else if (found.kind === "book") {
          putBook(found.sections, found.title, id, found.position)
        } else {
          put(found.text, id, found.position)
        }
      })
      // A text that is gone, or a browser that keeps no database.
      .catch(() => {
        if (kept.current === id) {
          put("", null, 0)
          navigate(shelf, true)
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
      .then(() => keepText(kept.current, typed, folder))
      .then(async (id) => {
        // Not if another text was opened meanwhile.
        if (puts.current !== during) {
          return
        }
        // The pictures the text came with are kept with it, once.
        if (!pictures.current.kept) {
          pictures.current.kept = true
          await keepPictures(id, pictures.current.files)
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
  const isText = pdf === null && book === null && text.trim() !== ""
  useEffect(() => {
    if (!chosen.keepTexts || !isText) {
      return undefined
    }
    const timer = setTimeout(() => keep(text), KEEP_AFTER)
    return () => clearTimeout(timer)
  }, [text, isText, chosen.keepTexts])

  // How a PDF is read follows the settings. A reading under way is of the
  // pages as they were, so it ends.
  const {
    readCaptions,
    readFootnotes,
    readTables,
    readReferences,
    readFormulas,
    readCharts,
    readPictures,
    readRunning,
    readMarks,
  } = chosen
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
        formulas: readFormulas,
        charts: readCharts,
        pictures: readPictures,
        running: readRunning,
        marks: readMarks,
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
    readFormulas,
    readCharts,
    readPictures,
    readRunning,
    readMarks,
    layoutModel,
  ])

  // So does how a text or a book is read.
  const saying = useRef(chosen)
  useEffect(() => {
    const before = saying.current
    saying.current = chosen
    const other =
      book !== null
        ? book.doc.setSaid(chosen)
        : pdf === null &&
          !saysTheSame(before, chosen) &&
          spokenOf(text, before) !== spokenOf(text, chosen)
    if (other) {
      player.stop()
    }
  }, [book, chosen, pdf, player, text])

  // The language of the text, told by the worker from its opening; of a PDF,
  // from the page in sight.
  const spokenNow =
    pdf !== null
      ? (pdf.doc.text(page)?.spoken ?? "")
      : book !== null
        ? book.doc.spoken(section)
        : null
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
    if (book !== null) {
      share = book.doc.share(place)
    } else if (pdf === null) {
      share = place / Math.max(1, toDocument(text, 0, chosen).spoken.length)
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
    if (book !== null) {
      // From where the last reading stopped, or else the section shown.
      const from =
        span?.start ?? (position > 0 ? position : sectionBase(section))
      setFollowing(true)
      setSection(Math.min(sectionOf(from), book.doc.sections.length - 1))
      book.doc.read(
        player,
        from,
        span !== undefined && span.end < book.doc.end ? span.end : undefined
      )
      return
    }
    const { spoken } = toDocument(text, 0, chosen)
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
    const place = player.place()
    if (book !== null && place !== null && sectionOf(place) !== section) {
      // The section being read is shown first; its words are found once it
      // is drawn.
      flushSync(() => setSection(sectionOf(place)))
    }
    ;(pdf === null ? textView : pdfHandle).current?.showReading()
  }

  // A book shows the section being read, as long as the reading is followed.
  const followed = following && chosen.follow
  const turn = useEffectEvent(() => {
    const place = reading ? player.place() : null
    if (
      book !== null &&
      followed &&
      place !== null &&
      sectionOf(place) !== section &&
      sectionOf(place) < book.doc.sections.length
    ) {
      setSection(sectionOf(place))
    }
  })
  useEffect(() => player.subscribe(turn), [player])

  /** Shows another section of the book, from its top. */
  function goTo(to: number) {
    if (book === null || to < 0 || to >= book.doc.sections.length) {
      return
    }
    // The reading goes on where it is; the view no longer follows it.
    if (reading) {
      setFollowing(false)
    }
    scrolled.current = { top: 0, share: 0 }
    setSection(to)
  }
  // Each section opens at its top, but for the one a reading is in, which
  // the reading itself brings into sight.
  useLayoutEffect(() => {
    if (book !== null && view.current !== null) {
      view.current.scrollTop = 0
    }
  }, [book, section])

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

  /** Opens a file the reader picked or dropped, of any kind Reader reads. */
  async function openFile(file: File) {
    setProblems([])
    setOpening(true)
    try {
      const taken = await takeFile(file)
      if (taken.kind === "text") {
        // Kept a moment later, as a text that is typed is.
        show(taken.text, null, 0)
        pictures.current = { files: taken.pictures, kept: false }
        return
      }
      // Kept first, so that the pages of a PDF are kept with it as they are
      // read.
      const id = chosen.keepTexts
        ? await keepTaken(taken, folder).catch(() => null)
        : null
      if (taken.kind === "book") {
        putBook(taken.sections, taken.title, id, 0)
        pictures.current = { files: taken.pictures, kept: true }
      } else {
        await putPdf(taken.pdf, taken.title, id, 0)
      }
      navigate({ view: "text", id })
    } catch (error) {
      setProblems([problemOf(error)])
      navigate(shelf)
    } finally {
      setOpening(false)
    }
  }

  // Files on their way to the library, one after another, each with the
  // folder it goes in.
  const waitingFiles = useRef<{ file: File; into: number | null }[]>([])
  const [adding, setAdding] = useState<{ done: number; of: number } | null>(
    null
  )

  /** Adds files to a folder of the library, without opening them. */
  async function addFiles(files: File[], into: number | null) {
    // The last first, so that the library, which lists the latest first, has
    // them in the order they were picked.
    // oxlint-disable-next-line unicorn/no-array-reverse -- A copy is turned.
    const turned = [...files].reverse().map((file) => ({ file, into }))
    waitingFiles.current.push(...turned)
    navigate(shelf)
    if (adding !== null) {
      setAdding({ ...adding, of: adding.of + files.length })
      return
    }
    setProblems([])
    setAdding({ done: 0, of: files.length })
    for (
      let next = waitingFiles.current.shift();
      next !== undefined;
      next = waitingFiles.current.shift()
    ) {
      const { file, into: place } = next
      try {
        // One at a time, for the memory a long book takes.
        // oxlint-disable-next-line no-await-in-loop
        const taken = await takeFile(file)
        try {
          // oxlint-disable-next-line no-await-in-loop
          await keepTaken(taken, place)
        } finally {
          if (taken.kind === "pdf") {
            taken.pdf.close()
          }
        }
      } catch (error) {
        setProblems((before) => [
          ...before,
          `${file.name}: ${problemOf(error)}`,
        ])
      }
      setAdding((now) => now && { ...now, done: now.done + 1 })
    }
    setAdding(null)
  }

  /** Opens one file, or adds several to the folder in sight. */
  function openFiles(files: File[]) {
    const [first] = files
    if (files.length > 1) {
      void addFiles(files, folder)
    } else if (first !== undefined) {
      void openFile(first)
    }
  }

  /** Back to what is open, or to the library when nothing is. */
  function back() {
    navigate(hasText ? { view: "text", id: entry } : shelf)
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

  // The way back from where a link of a PDF led, while that is in sight.
  const origin =
    pdf !== null &&
    here &&
    leapt?.from !== undefined &&
    Math.abs(page - leapt.spot.page) <= 2
      ? { page: leapt.from, onReturn: () => history.back() }
      : null

  // An open tab takes the site's newer version in the library, where nothing
  // is lost by it: a text is kept with the place its reading came to.
  const canRenew = useEffectEvent(
    () =>
      route.view === "library" &&
      (entry !== null || !hasText) &&
      adding === null &&
      !opening &&
      !picking.current &&
      !state.pending &&
      state.status !== "playing" &&
      // A voice is being downloaded.
      state.loadProgress === null &&
      libraryHandle.current?.isIdle() !== false &&
      document.querySelector(
        "[role=dialog], [role=alertdialog], [role=menu]"
      ) === null
  )
  // What is written, and how far it was read, is kept a moment later.
  const isSaved = useEffectEvent(
    async () =>
      entry === null || (await isKept(entry, position, isText ? text : null))
  )
  const renewSoon = useEffectEvent(async (tries: number): Promise<void> => {
    if (canRenew() && (await isSaved()) && canRenew()) {
      renew()
    } else if (tries > 1) {
      await new Promise((resolve) => setTimeout(resolve, KEEP_AFTER))
      await renewSoon(tries - 1)
    }
  })
  useEffect(() => {
    const look = () => {
      // The files chosen come after the focus does.
      if (picking.current) {
        setTimeout(() => {
          picking.current = false
        }, 1000)
        return
      }
      void hasOther()
        .then((other) => (other ? renewSoon(RENEW_TRIES) : undefined))
        // A library that cannot be read is left as it is.
        .catch(() => undefined)
    }
    look()
    // On the way back to the tab, and while it waits out of sight.
    const waiting = setInterval(() => document.hidden && look(), RENEW_EVERY)
    document.addEventListener("visibilitychange", look)
    window.addEventListener("focus", look)
    return () => {
      clearInterval(waiting)
      document.removeEventListener("visibilitychange", look)
      window.removeEventListener("focus", look)
    }
  }, [route.view])

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    // Keys pressed in a dialog or a menu are its own: Escape closes it, and a
    // letter in a menu moves to an item.
    if (inPopup(event.target)) {
      return
    }
    if (libraryHandle.current?.onKey(event) === true) {
      event.preventDefault()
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
    const visit = (to: Route) =>
      act(() => (route.view === to.view ? back() : navigate(to)))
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
        if (showView && here && book === null) {
          act(edit)
        }
        return
      case "n":
        act(() => show("", null, 0))
        return
      case "l":
        visit(shelf)
        return
      case "o":
        act(pickFiles)
        return
      case "b":
        if (origin !== null) {
          act(origin.onReturn)
        }
        return
      case "g":
        if ((pdf !== null || book !== null) && here) {
          act(() => setPagesOpen(true))
        }
        return
      case "v":
        act(() => setVoices({ language: null }))
        return
      case "s":
        visit({ view: "settings" })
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

  // Files dropped on the text or on the library are opened; Open files does
  // the same for the keyboard.
  const drop = {
    onDragOver(event: DragEvent) {
      if (event.dataTransfer.types.includes("Files")) {
        event.preventDefault()
      }
    },
    onDrop(event: DragEvent) {
      const dropped = [...event.dataTransfer.files]
      if (dropped.length > 0) {
        event.preventDefault()
        openFiles(dropped)
      }
    },
  }
  // Text pasted over the library is a new text, and files pasted there are
  // opened.
  const paste = useEffectEvent((event: ClipboardEvent) => {
    if (route.view !== "library" || isEditable(event.target)) {
      return
    }
    const files = [...(event.clipboardData?.files ?? [])]
    const pasted = event.clipboardData?.getData("text/plain") ?? ""
    if (files.length > 0) {
      event.preventDefault()
      openFiles(files)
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
    pdf !== null
      ? pdf.title
      : book !== null
        ? book.title
        : hasText
          ? titleOf(text) || "Untitled"
          : null
  // The tab is named for the view, or for the text that is open.
  const tab =
    route.view === "library"
      ? (folders?.find((each) => each.id === folder)?.name ?? "Library")
      : route.view === "settings"
        ? "Settings"
        : title
  // The page a reading of a PDF is on, and what the bar says while a PDF's
  // pages wait for the models that read them.
  const placeRead = reading ? player.place() : null
  const pageRead =
    placeRead === null
      ? undefined
      : pdf !== null
        ? { page: pageOf(placeRead), of: pdf.doc.pages }
        : book !== null
          ? {
              page: sectionOf(placeRead),
              of: book.doc.sections.length,
              part: true,
            }
          : undefined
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
  // From the library itself, its top; from elsewhere, where one was in it.
  const home: Route =
    route.view === "library" ? { view: "library", folder: null } : shelf
  useEffect(() => {
    document.title = tab === null ? "Reader" : `${tab} · Reader`
  }, [tab])

  return (
    <TooltipProvider>
      <div className="flex h-screen flex-col supports-[height:1svh]:h-svh">
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3 max-[23rem]:px-1">
          <div className="flex min-w-0 items-center gap-1">
            <Tooltip>
              <TooltipTrigger
                render={
                  // oxlint-disable-next-line jsx-a11y/anchor-has-content, jsx-a11y/control-has-associated-label -- The trigger gives it its content.
                  <a
                    href={hrefOf(home)}
                    aria-keyshortcuts={shortcuts.library.aria}
                    aria-current={route.view === "library" ? "page" : undefined}
                    onClick={(event) => {
                      if (isForHere(event)) {
                        event.preventDefault()
                        navigate(home)
                      }
                    }}
                    className="flex h-7 shrink-0 flex-wrap content-start items-center gap-2 overflow-hidden rounded-md px-1.5 py-1 text-sm font-semibold outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/30 max-sm:shrink"
                  />
                }
              >
                <Logo />
                {/* On a phone the name wraps out of sight where it has no
                    room beside the buttons. */}
                <span>Reader</span>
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
                      if (isForHere(event)) {
                        event.preventDefault()
                        back()
                      }
                    }}
                    className="truncate rounded-md px-1.5 py-1 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
                  >
                    {title}
                  </a>
                )}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1 max-[23rem]:gap-0">
            <AddMenu
              // The library has buttons of its own for it.
              hidden={route.view === "library"}
              onNew={() => show("", null, 0)}
              onPick={pickFiles}
            />
            {/* Edit and Done editing share a place, kept while the field is
                empty, so that nothing moves. */}
            {pdf !== null ? (
              here && (
                <PageMenu
                  doc={pdf.doc}
                  page={page}
                  open={pagesOpen}
                  onOpenChange={setPagesOpen}
                  onGo={(to) => {
                    // The reading goes on where it is, no longer followed.
                    if (reading) {
                      setFollowing(false)
                    }
                    pdfHandle.current?.goTo(to)
                  }}
                  returnTo={pdfView}
                />
              )
            ) : book !== null ? (
              here && (
                <ContentsMenu
                  doc={book.doc}
                  section={section}
                  open={pagesOpen}
                  onOpenChange={setPagesOpen}
                  onGo={goTo}
                  returnTo={view}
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
              folder={route.folder}
              current={entry}
              onOpen={openKept}
              onFolder={(id, replace) =>
                navigate({ view: "library", folder: id }, replace)
              }
              onNew={() => show("", null, 0)}
              onPick={pickFiles}
              onRemoved={() => put("", null, 0)}
              onFiles={(files, into) => void addFiles(files, into)}
              adding={adding}
              problems={problems}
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
              "resize-none bg-transparent placeholder:text-muted-foreground"
            )}
          />
          <Pictures value={picture}>
            <TextView
              ref={view}
              handle={textView}
              bar={bar}
              following={followed}
              lit={{
                word: chosen.highlightWord,
                sentence: chosen.highlightSentence,
              }}
              onScrollAway={() => setFollowing(false)}
              shown={showView && here}
              reading={reading}
              textDocument={textDocument}
              whole={wholeBook}
              after={
                book !== null && (
                  <SectionLinks doc={book.doc} section={section} onGo={goTo} />
                )
              }
              player={player}
              onScroll={keepScroll}
              onRead={read}
              className={cn(TEXT, "overflow-y-auto wrap-break-word")}
            />
          </Pictures>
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
            origin={origin}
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
            floating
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
      <input
        ref={picker}
        type="file"
        multiple
        // Any file: a list of kinds would keep some systems from offering
        // the ones they have no name for, such as a book.
        hidden
        onChange={(event) => {
          const picked = [...(event.target.files ?? [])]
          // The same files can be picked again.
          event.target.value = ""
          openFiles(picked)
        }}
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
            ? (spokenNow ?? toDocument(text, 0, chosen).spoken).slice(
                0,
                EXCERPT
              )
            : ""
        }
      />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </TooltipProvider>
  )
}

// The ways on from the end of a section of a book: to the section before
// it and to the one after.
function SectionLinks({
  doc,
  section,
  onGo,
}: {
  doc: BookDocument
  section: number
  onGo: (section: number) => void
}) {
  const before = doc.sections[section - 1]
  const after = doc.sections[section + 1]
  return (
    <nav
      aria-label="Sections"
      className="mt-[3em] flex cursor-default items-start justify-between gap-4 border-t pt-[1em] font-sans text-sm"
    >
      {before === undefined ? (
        <span />
      ) : (
        <Button
          variant="ghost"
          className="h-auto min-w-0 shrink justify-start py-1.5 text-left whitespace-normal text-muted-foreground"
          onClick={() => onGo(section - 1)}
        >
          <ArrowLeft aria-hidden="true" />
          <span className="line-clamp-2">{before.title}</span>
        </Button>
      )}
      {after !== undefined && (
        <Button
          variant="ghost"
          className="h-auto min-w-0 shrink justify-end py-1.5 text-right whitespace-normal"
          onClick={() => onGo(section + 1)}
        >
          <span className="line-clamp-2">{after.title}</span>
          <ArrowRight aria-hidden="true" />
        </Button>
      )}
    </nav>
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
