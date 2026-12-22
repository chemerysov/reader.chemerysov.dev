import { cn } from "cn"
import {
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

  const status = describe(state, hasText, reading)
  const failed =
    state.error !== null &&
    (state.status === "ready" || state.status === "error")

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
          className="pointer-events-auto h-8 animate-in gap-3 rounded-xl bg-popover/90 px-3 shadow-lg shadow-black/5 backdrop-blur-md duration-200 fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none dark:bg-popover/90 dark:shadow-black/40 pointer-fine:pr-1.5"
        >
          <span className="flex items-center gap-1.5">
            <LocateFixed aria-hidden="true" />
            Follow reading
          </span>
          <Keys shortcut={shortcuts.follow} className="pointer-coarse:hidden" />
        </Button>
      )}
      {/* On a phone the status takes a line of its own under the buttons. */}
      <div className="pointer-events-auto flex items-center gap-1 rounded-xl border bg-popover/90 p-1.5 shadow-lg shadow-black/5 backdrop-blur-md max-sm:grid max-sm:grid-cols-[repeat(5,auto)] max-sm:justify-items-center dark:shadow-black/40">
        <BarButton
          label="Previous sentence"
          shortcut={shortcuts.previous}
          disabled={!reading}
          onClick={() => onStep(-1)}
        >
          <SkipBack className="fill-current" aria-hidden="true" />
        </BarButton>
        <Button
          onClick={onToggle}
          disabled={!canToggle}
          aria-keyshortcuts={`${shortcuts.toggle.aria} ${shortcuts.toggleInField.aria}`}
          className="min-w-26 justify-between gap-3 pointer-coarse:justify-center pointer-fine:min-w-36 pointer-fine:pr-1"
        >
          <span className="flex items-center gap-1.5">
            <primary.Icon className="fill-current" aria-hidden="true" />
            {primary.label}
          </span>
          {/* Touch screens have no keys to press. */}
          <KbdGroup className="pointer-coarse:hidden">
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
        <div
          aria-hidden="true"
          className="mx-1 h-4 w-px bg-border max-sm:hidden"
        />
        <p
          className={cn(
            "w-40 px-1 text-xs max-sm:col-span-5 max-sm:w-auto max-sm:pb-0.5",
            failed ? "text-destructive" : "text-muted-foreground tabular-nums"
          )}
        >
          {status}
        </p>
      </div>
    </div>
  )
}

function BarButton({
  label,
  shortcut,
  disabled,
  onClick,
  children,
}: {
  label: string
  shortcut: Shortcut
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            aria-keyshortcuts={shortcut.aria}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>
        {label} <Keys shortcut={shortcut} />
      </TooltipContent>
    </Tooltip>
  )
}

function describe(
  state: PlayerState,
  hasText: boolean,
  reading: boolean
): string {
  if (reading) {
    return state.buffering || state.chunkCount === 0
      ? "Preparing speech"
      : `Sentence ${state.chunkIndex + 1} of ${state.chunkCount}`
  }
  switch (state.status) {
    case "loading":
      return state.loadProgress !== null
        ? `Downloading voice ${Math.round(state.loadProgress * 100)}%`
        : "Preparing the voice"
    case "error":
      return "Could not load the voice"
    case "idle":
      if (hasText) {
        return `Downloads ${state.megabytes} MB first`
      }
      break
    case "ready":
      if (state.error !== null) {
        return "Could not read the text"
      }
      if (hasText) {
        return "Ready"
      }
      break
  }
  return hasText ? "" : "Paste text to begin"
}
