import { ChevronDown } from "lucide-react"
import type { KeyboardEvent } from "react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Keys } from "@/components/keys"
import { usePortalContainer } from "@/components/portal"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { shortcuts } from "@/lib/keyboard"
import { formatSpeed, QUARTERS, speeds } from "@/speech/speed"

type SpeedMenuProps = {
  speed: number
  onChange: (speed: number) => void
}

/** The speed in the player bar, with its menu. */
export function SpeedMenu({ speed, onChange }: SpeedMenuProps) {
  // In the extension's frame on another's page, an open menu leaves that
  // page as it is: it locks no scrolling there.
  const framed = usePortalContainer() !== undefined
  return (
    <DropdownMenu modal={!framed}>
      <Tooltip>
        <DropdownMenuTrigger
          render={
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="lg"
                  aria-label={`Speed, ${formatSpeed(speed)}`}
                  aria-keyshortcuts={shortcuts.speed.aria}
                  className="w-12 px-0 tabular-nums"
                />
              }
            />
          }
        >
          {formatSpeed(speed)}
        </DropdownMenuTrigger>
        <TooltipContent>
          Speed <Keys shortcut={shortcuts.speed} />
        </TooltipContent>
      </Tooltip>
      <SpeedGrid side="top" align="center" speed={speed} onChange={onChange} />
    </DropdownMenu>
  )
}

/** The speed in the settings, drawn as the lists beside it are. */
export function SpeedSelect({ speed, onChange }: SpeedMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Speed, ${formatSpeed(speed)}`}
        className="flex h-7 min-w-44 items-center justify-between gap-1.5 rounded-md border border-input bg-input/20 px-2 py-1.5 text-xs/relaxed transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30 dark:hover:bg-input/50"
      >
        {formatSpeed(speed)}
        <ChevronDown
          className="size-3.5 text-muted-foreground"
          aria-hidden="true"
        />
      </DropdownMenuTrigger>
      <SpeedGrid side="bottom" align="end" speed={speed} onChange={onChange} />
    </DropdownMenu>
  )
}

/**
 * Every speed at once, a row for each whole one, which ends it. The two
 * places before the first speed hold the menu's name.
 */
function SpeedGrid({
  side,
  align,
  speed,
  onChange,
}: SpeedMenuProps & { side: "top" | "bottom"; align: "center" | "end" }) {
  return (
    <DropdownMenuContent
      side={side}
      align={align}
      className="w-auto"
      onKeyDown={moveInGrid}
    >
      <DropdownMenuGroup>
        <DropdownMenuRadioGroup
          value={speed}
          onValueChange={(value: number) => onChange(value)}
          className="grid grid-cols-4 gap-0.5"
        >
          <DropdownMenuLabel className="col-span-2 self-center">
            Speed
          </DropdownMenuLabel>
          {speeds.values.map((each) => (
            <DropdownMenuRadioItem
              key={each}
              value={each}
              closeOnClick
              className="h-8 w-13 justify-center px-0 tabular-nums *:data-[slot=dropdown-menu-radio-item-indicator]:hidden pointer-coarse:h-10 pointer-coarse:w-15 pointer-coarse:text-sm data-checked:bg-primary/12 data-checked:font-semibold data-checked:text-primary data-checked:focus:bg-primary/20 data-checked:focus:text-primary"
            >
              {formatSpeed(each)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
    </DropdownMenuContent>
  )
}

const MOVES: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -QUARTERS,
  ArrowDown: QUARTERS,
}

// A menu's arrows go through its items one by one. Here they go the way they
// point, from the speed that is set when none is lit up yet.
function moveInGrid(
  event: KeyboardEvent<HTMLElement> & { preventBaseUIHandler: () => void }
) {
  const move = MOVES[event.key]
  if (move === undefined) {
    return
  }
  event.preventDefault()
  event.preventBaseUIHandler()
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      '[role="menuitemradio"]'
    ),
  ]
  const at = items.findIndex((item) => item === document.activeElement)
  const next =
    at === -1
      ? items.find((item) => item.matches("[data-checked]"))
      : items[at + move]
  next?.focus()
}
