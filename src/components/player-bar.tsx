import { cn } from "cn"
import {
  LoaderCircle,
  LocateFixed,
  type LucideIcon,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Undo2,
} from "lucide-react"
import type { ReactNode, RefObject } from "react"

import { Island, PillControls } from "@/components/island"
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
import { settings, useSettings } from "@/lib/settings"
import { usePhone } from "@/lib/use-phone"
import { formatTime } from "@/speech/remaining"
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
  /** The page a link was pressed on, counted from 0, and the way back to it. */
  origin?: { page: number; onReturn: () => void } | null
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
  /** What the bar opens up to hold, above its buttons. */
  panel?: ReactNode
  /**
   * On a phone, a pill at a side of the text takes the bar's place while the
   * voice speaks.
   */
  floating?: boolean
  onToggle: () => void
  onStop: () => void
  onStep: (direction: 1 | -1) => void
  onSpeed: (speed: number) => void
  onFollow: () => void
}

/** A button above the bar, for as long as there is a use for it. */
function Floating({
  label,
  Icon,
  shortcut,
  onClick,
}: {
  label: string
  Icon: LucideIcon
  shortcut: Shortcut
  onClick: () => void
}) {
  return (
    <Button
      variant="outline"
      onClick={onClick}
      aria-keyshortcuts={shortcut.aria}
      size="lg"
      className="pointer-events-auto animate-in gap-3 rounded-xl bg-popover/90 px-3 shadow-lg shadow-black/5 backdrop-blur-md duration-200 fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none dark:bg-popover/90 dark:shadow-black/40 pointer-fine:pr-1.5"
    >
      <span className="flex items-center gap-1.5">
        <Icon aria-hidden="true" />
        {label}
      </span>
      <Keys shortcut={shortcut} className="pointer-coarse:hidden" />
    </Button>
  )
}

export function PlayerBar({
  ref,
  state,
  hasText,
  following,
  resumes,
  origin,
  notice,
  page,
  waiting,
  issue,
  more,
  panel,
  floating = false,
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
  const { floatingButtons, buttonsPlace } = useSettings()
  const movable = usePhone() && floating && floatingButtons
  // Only while the voice speaks: paused, everything is at hand again.
  const floats = movable && reading && state.status === "playing"
  // The bar out of sight is as it will come back.
  const primary =
    reading && state.status === "playing" && !floats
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
      // What stands above the bar goes down to the foot when the bar leaves
      // it, clear of the pill beside it.
      className="pointer-events-none absolute inset-x-0 bottom-6 flex flex-col items-center gap-2 px-4 [&>:not([data-bar])]:mr-(--beside-right) [&>:not([data-bar])]:ml-(--beside-left) [&>:not([data-bar])]:translate-y-(--sunk) [&>:not([data-bar])]:transition-[margin] [&>:not([data-bar])]:duration-300 motion-reduce:[&>:not([data-bar])]:transition-none"
    >
      {!floats && notice}
      <div className="flex flex-wrap justify-center gap-2 empty:hidden">
        {origin != null && (
          <Floating
            label={`Back to page ${origin.page + 1}`}
            Icon={Undo2}
            shortcut={shortcuts.back}
            onClick={origin.onReturn}
          />
        )}
        {/* Once the reader has scrolled away from the reading. */}
        {reading && !following && (
          <Floating
            label="Follow reading"
            Icon={LocateFixed}
            shortcut={shortcuts.follow}
            onClick={onFollow}
          />
        )}
      </div>
      {/* On a phone the status takes a line of its own, above the buttons, so
          that they stay where they are when it comes and goes. */}
      <Island
        movable={movable}
        place={buttonsPlace}
        onPlace={(place) => settings.set({ buttonsPlace: place })}
        floats={floats}
        pill={
          <PillControls
            speed={state.speed}
            buffering={state.buffering}
            onToggle={onToggle}
            onStep={onStep}
            onSpeed={onSpeed}
          />
        }
      >
        {panel}
        <div
          className={cn(
            "flex items-center justify-center gap-1 p-1.5 max-sm:flex-wrap",
            // One button more has to fit the line.
            more !== undefined && "max-sm:gap-0"
          )}
        >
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
            data-toggle=""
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
                className="bg-primary-key text-primary-foreground"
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
                failed
                  ? "text-destructive"
                  : "text-muted-foreground tabular-nums"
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
        </div>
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
      </Island>
    </div>
  )
}

export function BarButton({
  label,
  shortcut,
  disabled = false,
  expanded,
  onClick,
  children,
}: {
  label: string
  shortcut?: Shortcut
  disabled?: boolean
  /** Whether what the button opens is open. */
  expanded?: boolean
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
            aria-expanded={expanded}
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
    if (page !== undefined) {
      return said(
        `${page.part === true ? "Part" : "Page"} ${page.page + 1} of ${page.of}`,
        `${page.page + 1} / ${page.of}`
      )
    }
    const at = state.chunkIndex + 1
    const times =
      state.times === null
        ? []
        : [
            `${formatTime(state.times.read / state.speed)} read`,
            `${formatTime(state.times.left / state.speed)} left`,
          ]
    return said(
      [`Sentence ${at} of ${state.chunkCount}`, ...times].join(", "),
      [`${at} / ${state.chunkCount}`, ...times].join(" · ")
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
