import { cn } from "cn"
import {
  LoaderCircle,
  LocateFixed,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
} from "lucide-react"
import type { ReactNode, RefObject } from "react"

import { Keys } from "@/components/keys"
import { SpeedMenu } from "@/components/speed-menu"
import { Button } from "@/components/ui/button"
import { KbdGroup } from "@/components/ui/kbd"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { type Shortcut, shortcuts } from "@/lib/keyboard"
import { megabytes } from "@/lib/megabytes"
import type { PlayerState } from "@/speech/speech-player"

type PlayerBarProps = {
  /** The bar and what floats above it. */
  ref: RefObject<HTMLDivElement | null>
  state: PlayerState
  hasText: boolean
  /** The view keeps what is being read in sight. */
  following: boolean
  /** A reading would go on from where the last one stopped. */
  resumes: boolean
  /** What sits above the bar, such as a note on the text's language. */
  notice: ReactNode
  /**
   * For a document: the page being read, counted from 0, of how many. A
   * book has parts in place of pages.
   */
  page?: { page: number; of: number; part?: boolean } | undefined
  /** What is said while nothing is read, in place of the voice's state. */
  waiting?: { label: string; share: number | null } | null | undefined
  /** What went wrong with the document, said while nothing is read. */
  issue?: string | null | undefined
  /** Buttons after the speed, where the page has no header to hold them. */
  more?: ReactNode
  onToggle: () => void
  onStop: () => void
  onStep: (direction: 1 | -1) => void
  onSpeed: (speed: number) => void
  onFollow: () => void
}

export function PlayerBar({
  ref,
  state,
  hasText,
  following,
  resumes,
  notice,
  page,
  waiting,
  issue,
  more,
  onToggle,
  onStop,
  onStep,
  onSpeed,
  onFollow,
}: PlayerBarProps) {
  const reading =
    !state.sample && (state.status === "playing" || state.status === "paused")
  const active = reading || state.pending
  const canToggle = reading || (hasText && !state.pending)
  const primary =
    reading && state.status === "playing"
      ? { label: "Pause", Icon: Pause }
      : reading
        ? { label: "Resume", Icon: Play }
        : { label: resumes ? "Continue" : "Read aloud", Icon: Play }

  const troubled = !reading && !state.pending && (issue ?? null) !== null
  const status = troubled
    ? said(issue ?? "")
    : describe(state, hasText, reading, page, waiting ?? null)
  const failed =
    troubled ||
    (state.error !== null &&
      (state.status === "ready" || state.status === "error"))

  return (
    <div
      ref={ref}
      className="pointer-events-none absolute inset-x-0 bottom-6 flex flex-col items-center gap-2 px-4"
    >
      {notice}
      {/* Once the reader has scrolled away from the reading. */}
      {reading && !following && (
        <Button
          variant="outline"
          onClick={onFollow}
          aria-keyshortcuts={shortcuts.follow.aria}
          size="lg"
          className="pointer-events-auto animate-in gap-3 rounded-xl bg-popover/90 px-3 shadow-lg shadow-black/5 backdrop-blur-md duration-200 fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none dark:bg-popover/90 dark:shadow-black/40 pointer-fine:pr-1.5"
        >
          <span className="flex items-center gap-1.5">
            <LocateFixed aria-hidden="true" />
            Follow reading
          </span>
          <Keys shortcut={shortcuts.follow} className="pointer-coarse:hidden" />
        </Button>
      )}
      {/* On a phone the status takes a line of its own, above the buttons, so
          that they stay where they are when it comes and goes. */}
      <div className="pointer-events-auto relative flex items-center gap-1 overflow-hidden rounded-xl border bg-popover/90 p-1.5 shadow-lg shadow-black/5 backdrop-blur-md max-sm:flex-wrap max-sm:justify-center dark:shadow-black/40">
        <BarButton
          label="Previous sentence"
          shortcut={shortcuts.previous}
          disabled={!reading}
          onClick={() => onStep(-1)}
        >
          <SkipBack className="fill-current" aria-hidden="true" />
        </BarButton>
        <Button
          size="lg"
          onClick={onToggle}
          disabled={!canToggle}
          aria-keyshortcuts={`${shortcuts.toggle.aria} ${shortcuts.toggleInField.aria}`}
          className="min-w-28 justify-between gap-3 px-3 max-sm:justify-center pointer-coarse:justify-center sm:pointer-fine:min-w-38 sm:pointer-fine:pr-1.5"
        >
          <span className="flex items-center gap-1.5">
            <primary.Icon className="fill-current" aria-hidden="true" />
            {primary.label}
          </span>
          {/* Touch screens have no keys to press, and a narrow window has no
              room for the key. */}
          <KbdGroup className="max-sm:hidden pointer-coarse:hidden">
            <Keys
              shortcut={shortcuts.toggle}
              className="bg-primary-foreground/15 text-primary-foreground"
            />
          </KbdGroup>
        </Button>
        <BarButton
          label="Next sentence"
          shortcut={shortcuts.next}
          disabled={!reading}
          onClick={() => onStep(1)}
        >
          <SkipForward className="fill-current" aria-hidden="true" />
        </BarButton>
        <BarButton
          label="Stop"
          shortcut={shortcuts.stop}
          disabled={!active}
          onClick={onStop}
        >
          <Square className="fill-current" aria-hidden="true" />
        </BarButton>
        <SpeedMenu speed={state.speed} onChange={onSpeed} />
        {more}
        {/* Said only while there is something to say. */}
        {status !== null && (
          <output
            className={cn(
              "flex items-center gap-1.5 py-1 pr-2 pl-3 text-xs whitespace-nowrap max-sm:order-first max-sm:basis-full max-sm:justify-center max-sm:px-0 sm:border-l",
              failed ? "text-destructive" : "text-muted-foreground tabular-nums"
            )}
          >
            {status.busy && (
              <LoaderCircle
                className="size-3.5 animate-spin"
                aria-hidden="true"
              />
            )}
            {status.text === status.label ? (
              status.label
            ) : (
              // Said in full to a screen reader, shown in short.
              <>
                <span className="sr-only">{status.label}</span>
                <span aria-hidden="true">{status.text}</span>
              </>
            )}
          </output>
        )}
        {/* How far through the text the reading is, along the bar's edge. */}
        {reading && (page !== undefined || state.chunkCount > 0) && (
          <div
            aria-hidden="true"
            className="absolute bottom-0 left-0 h-0.5 bg-primary/70 transition-[width] duration-300"
            style={{
              width: `${
                (page === undefined
                  ? (state.chunkIndex + 1) / state.chunkCount
                  : (page.page + 1) / page.of) * 100
              }%`,
            }}
          />
        )}
      </div>
    </div>
  )
}

export function BarButton({
  label,
  shortcut,
  disabled = false,
  onClick,
  children,
}: {
  label: string
  shortcut?: Shortcut
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-lg"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            {...(shortcut !== undefined && {
              "aria-keyshortcuts": shortcut.aria,
            })}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>
        {shortcut === undefined ? (
          label
        ) : (
          <>
            {label} <Keys shortcut={shortcut} />
          </>
        )}
      </TooltipContent>
    </Tooltip>
  )
}

/** What the bar says beside its buttons: said in full, shown in short. */
type Status = { label: string; text: string; busy: boolean }

const said = (label: string, text = label, busy = false): Status => ({
  label,
  text,
  busy,
})

function describe(
  state: PlayerState,
  hasText: boolean,
  reading: boolean,
  page: PlayerBarProps["page"],
  waiting: NonNullable<PlayerBarProps["waiting"]> | null
): Status | null {
  if (reading) {
    if (state.buffering || (state.chunkCount === 0 && page === undefined)) {
      return said("Preparing speech", "", true)
    }
    return page === undefined
      ? said(
          `Sentence ${state.chunkIndex + 1} of ${state.chunkCount}`,
          `${state.chunkIndex + 1} / ${state.chunkCount}`
        )
      : said(
          `${page.part === true ? "Part" : "Page"} ${page.page + 1} of ${page.of}`,
          `${page.page + 1} / ${page.of}`
        )
  }
  if (waiting !== null && state.status !== "error" && !state.pending) {
    return waiting.share === null
      ? said(waiting.label, "", true)
      : said(
          `${waiting.label} ${Math.round(waiting.share * 100)}%`,
          `${Math.round(waiting.share * 100)}%`,
          true
        )
  }
  switch (state.status) {
    case "loading":
      return state.loadProgress !== null
        ? said(
            `Downloading voice ${Math.round(state.loadProgress * 100)}%`,
            `${Math.round(state.loadProgress * 100)}%`,
            true
          )
        : said("Preparing the voice", "", true)
    case "error":
      return said("Could not load the voice")
    case "idle":
      return hasText ? said(`Downloads ${megabytes(state.megabytes)}`) : null
    case "ready":
      return state.error !== null ? said("Could not read the text") : null
    default:
      return state.pending ? said("Preparing speech", "", true) : null
  }
}
