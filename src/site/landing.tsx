import {
  AudioLines,
  Gauge,
  Highlighter,
  Keyboard,
  Languages as LanguagesIcon,
  LibraryBig,
  type LucideIcon,
  Pause,
  SkipBack,
  SkipForward,
  Square,
} from "lucide-react"
import type { ReactNode } from "react"

import { Logo } from "@/components/logo"
import { downloadOf, languagesOf, MODELS } from "@/speech/catalog"

import { Site, TextLink } from "./layout"
import { SOURCE } from "./links"

const VOICES = MODELS.reduce((sum, model) => sum + model.voices.length, 0)
const LANGUAGES = new Set(MODELS.flatMap(languagesOf)).size
// What the smallest and the largest model download for English.
const SIZES = MODELS.map((model) => downloadOf(model, "webgpu", "en"))
const SMALLEST = Math.min(...SIZES)
const LARGEST = Math.max(...SIZES)

// The sentence the picture of the reader is shown reading, word by word.
const BEING_READ = "A voice made on your own device reads it back to you,"

export function Landing() {
  return (
    <Site glow>
      <section>
        <div className="mx-auto grid max-w-5xl items-center gap-12 px-6 pt-14 pb-16 md:grid-cols-[1.05fr_1fr] md:pt-24 md:pb-28">
          <div className="flex flex-col items-start gap-6">
            <p className="rounded-full border px-3 py-1 text-xs text-muted-foreground">
              Free and open source
            </p>
            <h1 className="text-4xl leading-[1.08] font-semibold tracking-tight text-balance sm:text-5xl">
              Reads your text aloud, on your own device.
            </h1>
            <p className="max-w-[34em] text-base/relaxed text-muted-foreground">
              Reader is a wrapper for local text-to-speech models. Paste a text
              and press play: a voice generated in your browser reads it to you,
              and nothing you paste leaves the device.
            </p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <a
                href="/app/"
                className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/85"
              >
                Open Reader
              </a>
              <a
                href="/voices/"
                className="text-sm text-muted-foreground underline decoration-foreground/20 underline-offset-4 hover:text-foreground"
              >
                Compare the voices
              </a>
            </div>
          </div>
          <Picture />
        </div>
      </section>

      <section className="border-t">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-14 md:py-20">
          <h2 className="text-sm font-medium text-primary">Why another one</h2>
          <p className="max-w-[30em] text-2xl/[1.35] font-medium tracking-tight text-balance sm:text-[1.75rem]/[1.3]">
            Open speech models are now good enough to listen to for hours, and
            small enough to run in a browser tab.{" "}
            <span className="text-muted-foreground">
              The programs around them have not caught up.
            </span>
          </p>
          <div className="flex max-w-[38em] flex-col gap-4 text-base/relaxed text-muted-foreground">
            <p>
              Most are demos: a box, a button and a file to download, with
              little thought for the hour of listening that follows. I wanted a
              reader I would use every day, so I made one, and it is free for
              anyone who wants the same.
            </p>
          </div>
        </div>
      </section>

      <section className="border-t">
        <div className="mx-auto max-w-5xl px-6 py-14 md:py-20">
          <div className="grid gap-x-12 gap-y-4 md:grid-cols-[1fr_1.6fr]">
            <h2 className="text-2xl font-semibold tracking-tight text-balance">
              A wrapper, and glad to be one
            </h2>
            <p className="max-w-[38em] text-base/relaxed text-muted-foreground">
              The voices are not Reader&rsquo;s. They are open models that other
              people trained and published, and Reader says which one you are
              hearing. What it adds is everything around them.
            </p>
          </div>
          <div className="mt-12 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
            <Point icon={Highlighter} title="It shows where it is">
              The sentence and the word being read are lit up as you hear them.
              Click any sentence to read from there, or select a passage to read
              only that.
            </Point>
            <Point icon={Gauge} title="Any speed">
              From 0.75× to 4×, changed while it reads. The speech is stretched
              in time, so the voice keeps its pitch.
            </Point>
            <Point icon={AudioLines} title="No waiting between sentences">
              Speech is prepared well ahead of what you hear, so a long sentence
              after a short one is ready when its turn comes.
            </Point>
            <Point
              icon={LanguagesIcon}
              title={`${VOICES} voices, ${LANGUAGES} languages`}
            >
              Four models, from {SMALLEST} MB to {LARGEST} MB. A voice asked to
              read a language it was not made for does its best, and Reader
              tells you when a better one exists.
            </Point>
            <Point icon={LibraryBig} title="A library that stays with you">
              The texts you read, and how far you got in each, are kept in your
              browser. Close the tab and carry on tomorrow.
            </Point>
            <Point icon={Keyboard} title="Made for long texts">
              Markdown is laid out as a document and read as it is shown. Every
              action has a key, and the page follows the reading.
            </Point>
          </div>
        </div>
      </section>

      <section className="border-t">
        <div className="mx-auto grid max-w-5xl gap-x-12 gap-y-4 px-6 py-14 md:grid-cols-[1fr_1.6fr] md:py-20">
          <h2 className="text-2xl font-semibold tracking-tight text-balance">
            Local means local
          </h2>
          <div className="flex max-w-[38em] flex-col gap-4 text-base/relaxed text-muted-foreground">
            <p>
              The model runs in your browser, on your graphics card or
              processor. There is no account, no cookie and no analytics, and
              this site&rsquo;s server keeps no record of who visits.
            </p>
            <p>
              The one thing that comes from elsewhere is the voice itself,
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
            <h2 className="text-2xl font-semibold tracking-tight">
              The models
            </h2>
            <a
              href="/voices/"
              className="text-sm text-muted-foreground underline decoration-foreground/20 underline-offset-4 hover:text-foreground"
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
                <p className="text-xs text-muted-foreground">{model.maker}</p>
                <h3 className="font-medium">{model.name}</h3>
                <p className="text-sm/relaxed text-muted-foreground">
                  {model.summary}
                </p>
                <p className="mt-auto pt-3 text-xs text-muted-foreground tabular-nums">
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
          <h2 className="text-2xl font-semibold tracking-tight">Open source</h2>
          <p className="max-w-[38em] text-base/relaxed text-muted-foreground">
            Reader is free software under the GNU General Public License. Read
            the code, run your own copy, or change it:{" "}
            <TextLink href={SOURCE}>it is all on GitHub</TextLink>.
          </p>
          <a
            href="/app/"
            className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/85"
          >
            Open Reader
          </a>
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
      <Icon className="mb-1 size-5 text-primary" aria-hidden="true" />
      <h3 className="font-medium">{title}</h3>
      <p className="text-sm/relaxed text-muted-foreground">{children}</p>
    </div>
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
      <div className="flex h-9 items-center gap-2 border-b px-4 text-xs font-medium">
        <Logo />
        Reader
      </div>
      <div className="px-6 pt-6 pb-24 text-[0.9375rem]/[1.85] sm:px-8">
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
        <div className="flex items-center gap-3 rounded-xl border bg-popover px-3 py-2 text-xs text-muted-foreground shadow-lg shadow-black/5 dark:shadow-black/40">
          <SkipBack className="size-3.5 fill-current" />
          <span className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground">
            <Pause className="size-3.5 fill-current" />
            Pause
          </span>
          <SkipForward className="size-3.5 fill-current" />
          <Square className="size-3.5 fill-current" />
          <span className="font-medium text-foreground tabular-nums">2×</span>
          <span className="max-sm:hidden">Sentence 2 of 3</span>
        </div>
      </div>
    </div>
  )
}
