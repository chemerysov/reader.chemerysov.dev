import { cn } from "cn"
import { Minus, Plus } from "lucide-react"
import type { ReactNode } from "react"

import { Keys } from "@/components/keys"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { shortcuts } from "@/lib/keyboard"
import {
  settings,
  type Theme,
  type Typeface,
  useSettings,
} from "@/lib/settings"
import { pageZooms, zoomed } from "@/lib/text-size"

const TYPEFACES: [Typeface, string][] = [
  ["sans", "Sans"],
  ["serif", "Serif"],
]
const THEMES: [Theme, string][] = [
  ["system", "Auto"],
  ["light", "Light"],
  ["dark", "Dark"],
]

/**
 * How the text looks: its size, its typeface and the theme. For a PDF, whose
 * pages are drawn as they are, the size is that of the pages.
 */
export function AppearanceMenu({
  textSize,
  pageZoom,
  onZoom,
}: {
  textSize: number
  /** Given while a PDF is open. */
  pageZoom: number | null
  onZoom: (direction: 1 | -1) => void
}) {
  const chosen = useSettings()
  const pages = pageZoom !== null
  const can = (direction: 1 | -1) =>
    pageZoom === null
      ? zoomed(textSize, direction) !== null
      : pageZooms.next(pageZoom, direction) !== pageZoom
  return (
    <Popover>
      <Tooltip>
        <PopoverTrigger
          render={
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Appearance"
                  className="text-[0.8125rem] font-semibold tracking-tight"
                />
              }
            />
          }
        >
          <span aria-hidden="true">Aa</span>
        </PopoverTrigger>
        <TooltipContent side="bottom">Appearance</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-60 gap-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <Step
            label={pages ? "Smaller pages" : "Smaller text"}
            disabled={!can(-1)}
            onClick={() => onZoom(-1)}
          >
            <Minus aria-hidden="true" />
            <Keys
              shortcut={shortcuts.smaller}
              className="pointer-coarse:hidden"
            />
          </Step>
          <span className="text-sm tabular-nums" aria-live="polite">
            {pageZoom === null
              ? `${textSize} px`
              : `${Math.round(pageZoom * 100)}%`}
          </span>
          <Step
            label={pages ? "Larger pages" : "Larger text"}
            disabled={!can(1)}
            onClick={() => onZoom(1)}
          >
            <Plus aria-hidden="true" />
            <Keys
              shortcut={shortcuts.larger}
              className="pointer-coarse:hidden"
            />
          </Step>
        </div>
        {!pages && (
          <Segments
            label="Typeface"
            value={chosen.typeface}
            options={TYPEFACES}
            onChange={(typeface) => settings.set({ typeface })}
          />
        )}
        <Segments
          label="Theme"
          value={chosen.theme}
          options={THEMES}
          onChange={(theme) => settings.set({ theme })}
        />
      </PopoverContent>
    </Popover>
  )
}

function Step({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="outline"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="gap-2 pointer-fine:pr-1"
    >
      {children}
    </Button>
  )
}

/** One choice among a few, all in sight. */
export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
}) {
  return (
    <fieldset className="flex rounded-md bg-muted p-0.5">
      <legend className="sr-only">{label}</legend>
      {options.map(([option, name]) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          onClick={() => onChange(option)}
          className={cn(
            "h-7 min-w-14 flex-1 rounded-[calc(var(--radius-md)-2px)] px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
            option === value
              ? "bg-background text-foreground shadow-sm dark:bg-muted-foreground/35"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {name}
        </button>
      ))}
    </fieldset>
  )
}
