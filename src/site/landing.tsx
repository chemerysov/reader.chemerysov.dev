import {
  BookOpen,
  FileText,
  Gauge,
  Globe,
  Highlighter,
  Keyboard,
  Languages as LanguagesIcon,
  LibraryBig,
  ListFilter,
  type LucideIcon,
  Pause,
  Play,
  ScanText,
  SkipBack,
  SkipForward,
  Square,
} from "lucide-react"
import type { ReactNode } from "react"

import { Logo } from "@/components/logo"
import { Kbd } from "@/components/ui/kbd"
import { downloadOf, languagesOf, MODELS } from "@/speech/catalog"

import { Action, Site, TextLink } from "./layout"
import { SOURCE } from "./links"

const VOICES = MODELS.reduce((sum, model) => sum + model.voices.length, 0)
const LANGUAGES = new Set(MODELS.flatMap(languagesOf)).size
// What the smallest and the largest model download for English.
const SIZES = MODELS.map((model) => downloadOf(model, "webgpu", "en"))
const SMALLEST = Math.min(...SIZES)
const LARGEST = Math.max(...SIZES)

// The sentence the picture of the reader is shown reading, word by word.
const BEING_READ = "A voice made on your own device reads it back to you,"

// Running text, large enough to read at arm's length.
const BODY = "max-w-[36em] text-lg/relaxed text-foreground/75"
const HEADING = "text-3xl font-semibold tracking-tight text-balance"

// What the recording reads is marked with this, in the order it is read
// (`tools/narrate.mjs`, `listen.tsx`).
const said = { "data-narrated": "" }

export function Landing() {
  return (
    <Site glow voice={<Voice />}>
      <section>
        <div className="mx-auto grid max-w-5xl items-center gap-12 px-6 pt-14 pb-16 md:grid-cols-[1.05fr_1fr] md:pt-24 md:pb-28">
          <div className="flex flex-col items-start gap-6">
            <h1
              {...said}
              className="text-4xl leading-[1.08] font-semibold tracking-tight text-balance sm:text-5xl"
            >
              Reads your text aloud, on your own device.
            </h1>
            <p {...said} className={BODY}>
              Reader is a free, open source wrapper for local text-to-speech
              models. Paste a text, or open a book, a document or a PDF, and a
              voice generated in your browser reads it to you. Nothing you read
              leaves the device.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Action href="/app/">Open Reader</Action>
              {/* Shown by the script that plays the recording, in a place kept
                  for it, so that nothing moves as it comes. */}
              <button
                type="button"
                data-listen=""
                className="invisible flex items-center gap-2 rounded-lg border bg-background/60 px-5 py-2.5 font-medium opacity-0 transition-[background-color,opacity] duration-300 hover:bg-muted"
              >
                <Play className="size-4 fill-current" aria-hidden="true" />
                Listen to this page
              </button>
            </div>
          </div>
          <Picture />
        </div>
      </section>

      <section className="border-t">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-14 md:py-20">
          <p
            {...said}
            className="max-w-[30em] text-2xl/[1.35] font-medium tracking-tight text-balance sm:text-3xl/[1.3]"
          >
            Open speech models are now good enough to listen to for hours, and
            small enough to run in a browser tab. The programs around them have
            not caught up.
          </p>
          <p {...said} className={BODY}>
            Most are demos: a box, a button and a file to download. I wanted a
            reader I would use every day, so I made one, and it is free for
            anyone who wants the same.
          </p>
        </div>
      </section>

      <section className="border-t">
        <div className="mx-auto max-w-5xl px-6 py-14 md:py-20">
          <div className="grid gap-x-12 gap-y-4 md:grid-cols-[1fr_1.6fr]">
            <h2 {...said} className={HEADING}>
              A wrapper, and glad to be one
            </h2>
            <p {...said} className={BODY}>
              The voices are open models that other people trained and
              published. Reader adds what goes around them.
            </p>
          </div>
          <div className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            <Point icon={Highlighter} title="It shows where it is">
              The sentence and the word being read are lit up as you hear them.
              Click any sentence to read from there.
            </Point>
            <Point icon={Gauge} title="Any speed">
              Up to four times the normal speed, changed while it reads, with
              the pitch kept and no waiting between sentences.
            </Point>
            <Point icon={ListFilter} title="You choose what is read">
              Footnotes and captions are read too, unless you switch them off. A
              table is read row by row, with the names of its columns.
            </Point>
            <Point
              icon={LanguagesIcon}
              title={`${VOICES} voices, ${LANGUAGES} languages`}
            >
              Four models, from {SMALLEST} to {LARGEST} megabytes. Reader tells
              you when another voice suits a text better.
            </Point>
            <Point icon={LibraryBig} title="A library that stays with you">
              Your texts and how far you got in each are kept in your browser,
              in folders of your own.
            </Point>
            <Point icon={Keyboard} title="Made for long texts">
              Markdown is laid out as a document, every action has a key, and
              the page follows the reading.
            </Point>
          </div>
        </div>
      </section>

      <section className="border-t">
        <div className="mx-auto max-w-5xl px-6 py-14 md:py-20">
          <div className="grid gap-x-12 gap-y-4 md:grid-cols-[1fr_1.6fr]">
            <h2 {...said} className={HEADING}>
              It opens the files you have
            </h2>
            <p {...said} className={BODY}>
              Books, documents, PDFs and saved web pages are opened in your
              browser and never uploaded. Books locked by their seller,
              spreadsheets and Pages files cannot be opened.
            </p>
          </div>
          <ul className="mt-10 grid gap-4 md:grid-cols-2">
            <Format
              icon={BookOpen}
              title="Books"
              kinds={["EPUB", "MOBI", "AZW", "AZW3", "PRC", "FB2"]}
            >
              Read chapter by chapter, with the book&rsquo;s own table of
              contents and its pictures.
            </Format>
            <Format
              icon={ScanText}
              title="PDFs and scans"
              kinds={["PDF", "JPG", "PNG", "WebP"]}
            >
              Shown as printed and read in the order of the columns. The words
              of a scanned page, or of a photo of one, are recognised on your
              device.
            </Format>
            <Format
              icon={FileText}
              title="Documents"
              kinds={["DOCX", "DOC", "ODT", "RTF", "PPTX", "ODP"]}
            >
              Word, OpenDocument and PowerPoint files are laid out with their
              headings, lists and tables.
            </Format>
            <Format
              icon={Globe}
              title="Web pages and plain text"
              kinds={[
                "HTML",
                "MHTML",
                "WEBARCHIVE",
                "MD",
                "TXT",
                "EML",
                "SRT",
                "VTT",
              ]}
            >
              A saved page is cut down to its article. Markdown, emails and
              subtitles open too.
            </Format>
          </ul>
        </div>
      </section>

      <section className="border-t">
        <div className="mx-auto grid max-w-5xl gap-x-12 gap-y-4 px-6 py-14 md:grid-cols-[1fr_1.6fr] md:py-20">
          <h2 {...said} className={HEADING}>
            Local means local
          </h2>
          <div className="flex flex-col gap-4">
            <p {...said} className={BODY}>
              The model runs in your browser, on your graphics card or
              processor. There is no account, no cookie and no analytics, and
              this site&rsquo;s server keeps no record of who visits.
            </p>
            <p {...said} className={BODY}>
              The one thing that comes from elsewhere is the models themselves:
              a voice, and for PDFs the models that read their pages, each
              downloaded once from Hugging Face and then kept in your browser.{" "}
              <TextLink href="/legal/">Privacy and terms</TextLink> has the
              details.
            </p>
          </div>
        </div>
      </section>

      <section className="border-t">
        <div className="mx-auto max-w-5xl px-6 py-14 md:py-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 {...said} className={HEADING}>
              The models
            </h2>
            <a
              href="/voices/"
              className="text-foreground/75 underline decoration-foreground/20 underline-offset-4 hover:text-foreground"
            >
              How to choose
            </a>
          </div>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {MODELS.map((model) => (
              <li
                key={model.id}
                className="flex flex-col gap-2 rounded-xl border bg-card p-5"
              >
                <h3 {...said} className="text-lg font-medium">
                  {model.name}
                </h3>
                <p {...said} className="text-foreground/75">
                  {model.summary}
                </p>
                <p className="mt-auto pt-3 text-sm text-muted-foreground tabular-nums">
                  {downloadOf(model, "webgpu", "en")} MB ·{" "}
                  {languagesOf(model).length} languages
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="border-t">
        <div className="mx-auto flex max-w-5xl flex-col items-start gap-5 px-6 py-14 md:py-20">
          <h2 {...said} className={HEADING}>
            Open source
          </h2>
          <p {...said} className={BODY}>
            Reader is free software under the GNU General Public License. Read
            the code, run your own copy, or change it:{" "}
            <TextLink href={SOURCE}>it is all on GitHub</TextLink>.
          </p>
          <Action href="/app/">Open Reader</Action>
        </div>
      </section>
    </Site>
  )
}

function Point({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon
  title: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <Icon className="mb-1 size-6 text-primary" aria-hidden="true" />
      <h3 {...said} className="text-lg font-medium">
        {title}
      </h3>
      <p {...said} className="text-foreground/75">
        {children}
      </p>
    </div>
  )
}

// A family of files Reader opens, with the endings of their names.
function Format({
  icon: Icon,
  title,
  kinds,
  children,
}: {
  icon: LucideIcon
  title: string
  kinds: string[]
  children: ReactNode
}) {
  return (
    <li className="flex flex-col gap-2 rounded-xl border bg-card p-5 sm:p-6">
      <Icon className="mb-1 size-6 text-primary" aria-hidden="true" />
      <h3 {...said} className="text-lg font-medium">
        {title}
      </h3>
      <p {...said} className="text-foreground/75">
        {children}
      </p>
      <ul
        aria-label={`Kinds of file: ${title}`}
        className="mt-auto flex flex-wrap gap-1.5 pt-4"
      >
        {kinds.map((kind) => (
          <li
            key={kind}
            className="rounded-md bg-primary/8 px-2 py-0.5 text-sm font-medium text-primary dark:bg-primary/16 dark:text-foreground"
          >
            {kind}
          </li>
        ))}
      </ul>
    </li>
  )
}

// What reads the page, shown while it is read (`listen.tsx`), as the app's
// header shows its voice.
function Voice() {
  return (
    <span className="flex items-center gap-1.5 text-sm font-medium not-in-data-listening:hidden max-sm:hidden">
      <span className="size-2 rounded-full bg-emerald-500" />
      Heart
      <span className="font-normal text-muted-foreground">AI voice</span>
    </span>
  )
}

// A picture of the reader at work, drawn by the page itself: a sentence lit
// up, and the word being heard moving along it.
function Picture() {
  return (
    <div
      aria-hidden="true"
      className="relative rounded-2xl border bg-card shadow-xl shadow-black/5 dark:shadow-black/40"
    >
      <div className="flex h-10 items-center gap-2 border-b px-4 text-sm font-semibold">
        <Logo />
        Reader
      </div>
      <div className="px-6 pt-6 pb-30 text-base/[1.85] sm:px-8">
        <p>Paste anything: an article, a chapter, your own draft.</p>
        <p className="mt-4">
          <span className="reading-sentence">
            {BEING_READ.split(" ").map((word, i, words) => (
              // oxlint-disable-next-line react/no-array-index-key -- The words of a fixed sentence, some of them twice.
              <span key={i}>
                <span className="reading-word">{word}</span>
                {i < words.length - 1 && " "}
              </span>
            ))}
          </span>{" "}
          at the speed you like, and the page keeps your place.
        </p>
        <p className="mt-4 text-muted-foreground">Nothing is sent anywhere.</p>
      </div>
      <div className="absolute inset-x-0 bottom-5 flex justify-center">
        {/* The app's bar (`player-bar.tsx`), drawn still. */}
        <div className="relative overflow-hidden rounded-xl border bg-popover p-1.5 text-xs font-medium shadow-lg shadow-black/5 dark:shadow-black/40 [&_svg]:size-4 [&_svg]:fill-current">
          <span className="block pt-0.5 pb-1.5 text-center font-normal text-muted-foreground tabular-nums">
            2 / 3 · &lt;1m read · &lt;1m left
          </span>
          <div className="flex items-center gap-1">
            {" "}
            <span className="flex size-8 items-center justify-center">
              <SkipBack />
            </span>
            <span className="flex h-8 min-w-28 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-primary-foreground sm:pointer-fine:min-w-38 sm:pointer-fine:justify-start sm:pointer-fine:pr-1.5">
              <Pause />
              Pause
              <Kbd className="ml-auto bg-primary-key text-primary-foreground max-sm:hidden pointer-coarse:hidden">
                Space
              </Kbd>
            </span>
            <span className="flex size-8 items-center justify-center">
              <SkipForward />
            </span>
            <span className="flex size-8 items-center justify-center">
              <Square />
            </span>
            <span className="w-12 text-center tabular-nums">2×</span>
          </div>{" "}
          <span className="absolute bottom-0 left-0 h-0.5 w-2/3 bg-primary/70" />
        </div>
      </div>
    </div>
  )
}
