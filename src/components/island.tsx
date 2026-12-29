import { cn } from "cn"
import {
  LoaderCircle,
  Minus,
  Pause,
  Plus,
  SkipBack,
  SkipForward,
} from "lucide-react"
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react"

import { Glass } from "@/components/glass"
import { Button } from "@/components/ui/button"
import { ARRIVES, type Place } from "@/lib/island"
import { formatSpeed, speeds } from "@/speech/speed"

type IslandProps = {
  /** On a phone, it may float. */
  movable: boolean
  floats: boolean
  /** Where it floats, and what keeps where it is left. */
  place: Place
  onPlace: (place: Place) => void
  pill: ReactNode
  children: ReactNode
}

/**
 * The glass the controls of a reading are on. On a phone it floats at a side
 * of the text while the voice speaks, and holds only what is wanted at once;
 * it is moved by dragging and stays where it was left. At rest, and
 * everywhere else, it lies along the foot and holds everything.
 */
export function Island({
  movable,
  floats,
  place: { x, y },
  onPlace,
  pill,
  children,
}: IslandProps) {
  const slot = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  const glass = useRef<Glass | null>(null)

  // A press meant for what was there reaches nothing for a moment: neither
  // what comes to lie there, nor the text left bare.
  const [there, setThere] = useState(floats)
  const arrived = there === floats
  useEffect(() => {
    const timer = setTimeout(() => setThere(floats), ARRIVES)
    return () => clearTimeout(timer)
  }, [floats])

  const keep = useRef(onPlace)
  useLayoutEffect(() => {
    keep.current = onPlace
  }, [onPlace])
  const begin = useEffectEvent(() => {
    const [bar, face, foot, side] = [
      slot.current,
      surface.current,
      dock.current,
      controls.current,
    ]
    // What holds the notes and, last, this lies in the room of the pill.
    const notes = bar?.parentElement
    const room = notes?.parentElement
    return notes && room && bar && face && foot && side
      ? new Glass(
          { root: notes, room, slot: bar, glass: face, dock: foot, pill: side },
          { floats, place: { x, y } },
          (place) => keep.current(place)
        )
      : null
  })
  useLayoutEffect(() => {
    if (!movable) {
      return undefined
    }
    const made = begin()
    glass.current = made
    return () => {
      made?.stop()
      glass.current = null
    }
  }, [movable])

  useLayoutEffect(() => glass.current?.rest({ x, y }), [x, y])
  useLayoutEffect(() => {
    glass.current?.fly(floats)
    // The focus goes along, from the button that reads to the one that pauses
    // and back.
    const [from, to] = floats ? [dock, controls] : [controls, dock]
    if (from.current?.contains(document.activeElement) === true) {
      to.current
        ?.querySelector<HTMLElement>("[data-toggle]")
        ?.focus({ preventScroll: true })
    }
  }, [floats])

  return (
    <div
      ref={slot}
      // What `isBesideBar` keeps taps from reading beside.
      data-bar={floats ? (arrived ? "floating" : "leaving") : "docked"}
      className="relative"
    >
      <div
        ref={surface}
        data-glass=""
        className={cn(
          "pointer-events-auto absolute top-0 left-0 size-full overflow-hidden rounded-xl border bg-popover/90 shadow-lg shadow-black/5 backdrop-blur-md dark:shadow-black/40",
          floats && "touch-none select-none [-webkit-touch-callout:none]"
        )}
      >
        {movable && (
          <div
            ref={controls}
            inert={!floats}
            className={cn(
              "absolute top-1/2 left-1/2 flex w-max flex-col items-center pt-1 data-row:flex-row-reverse data-row:pt-0 data-row:pr-1",
              !floats && "invisible opacity-0"
            )}
          >
            {pill}
          </div>
        )}
      </div>
      <div
        ref={dock}
        inert={floats}
        className={cn(
          "relative overflow-hidden rounded-xl border border-transparent",
          !floats && arrived && "pointer-events-auto"
        )}
      >
        {children}
      </div>
    </div>
  )
}

type PillProps = {
  speed: number
  /** The voice is still making what comes next. */
  buffering: boolean
  onToggle: () => void
  onStep: (direction: 1 | -1) => void
  onSpeed: (speed: number) => void
}

/**
 * What is wanted at once while a text is heard: the speed between its two
 * steps, a sentence on and back beyond them, and the pause.
 */
export function PillControls({
  speed,
  buffering,
  onToggle,
  onStep,
  onSpeed,
}: PillProps) {
  const faster = speeds.next(speed, 1)
  const slower = speeds.next(speed, -1)
  return (
    <>
      <PillButton label="Next sentence" onClick={() => onStep(1)}>
        <SkipForward className="fill-current" aria-hidden="true" />
      </PillButton>
      <PillButton
        label="Faster"
        disabled={faster === speed}
        onClick={() => onSpeed(faster)}
      >
        <Plus strokeWidth={2.5} aria-hidden="true" />
      </PillButton>
      <span className="flex h-5 w-12 items-center justify-center text-sm font-semibold tabular-nums">
        <span className="sr-only">Speed </span>
        {formatSpeed(speed)}
      </span>
      <PillButton
        label="Slower"
        disabled={slower === speed}
        onClick={() => onSpeed(slower)}
      >
        <Minus strokeWidth={2.5} aria-hidden="true" />
      </PillButton>
      <PillButton label="Previous sentence" onClick={() => onStep(-1)}>
        <SkipBack className="fill-current" aria-hidden="true" />
      </PillButton>
      <PillButton label="Pause" toggles onClick={onToggle}>
        <span className="flex size-9.5 items-center justify-center rounded-full bg-primary text-primary-foreground">
          {buffering ? (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          ) : (
            <Pause className="fill-current" aria-hidden="true" />
          )}
        </span>
      </PillButton>
    </>
  )
}

/** The whole square takes the tap, not only the picture in it. */
function PillButton({
  label,
  toggles = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string
  toggles?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="ghost"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      {...(toggles && { "data-toggle": "" })}
      className={cn(
        "w-12 touch-none rounded-full p-0 transition-none *:transition-transform *:duration-150 active:*:scale-86 active:not-aria-[haspopup]:translate-y-0 [&_svg:not([class*='size-'])]:size-5",
        toggles ? "h-12" : "h-11"
      )}
    >
      {children}
    </Button>
  )
}
