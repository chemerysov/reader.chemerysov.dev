import { cn } from "cn"
import { List } from "lucide-react"
import type { RefObject } from "react"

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
import type { BookDocument } from "@/book/document"
import { shortcuts } from "@/lib/keyboard"

type ContentsMenuProps = {
  doc: BookDocument
  /** The section shown, counted from 0. */
  section: number
  open: boolean
  onOpenChange: (open: boolean) => void
  onGo: (section: number) => void
  /** What has the focus once the menu closes: the text. */
  returnTo: RefObject<HTMLElement | null>
}

/** A book's table of contents, and the way to any part of it. */
export function ContentsMenu({
  doc,
  section,
  open,
  onOpenChange,
  onGo,
  returnTo,
}: ContentsMenuProps) {
  const contents = doc.contents()
  // The entry the section shown belongs to: the last that starts at or
  // before it.
  const current = contents.findLast((entry) => entry.section <= section)
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <PopoverTrigger
          render={
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Contents"
                  aria-keyshortcuts={shortcuts.pages.aria}
                  className="[&_svg:not([class*='size-'])]:size-4"
                />
              }
            />
          }
        >
          <List aria-hidden="true" />
        </PopoverTrigger>
        <TooltipContent side="bottom">
          Contents <Keys shortcut={shortcuts.pages} />
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        align="end"
        className="w-80 max-w-[calc(100vw-1rem)] p-2"
        finalFocus={returnTo}
      >
        <ul
          aria-label="Contents"
          className="-mx-0.5 flex max-h-[min(28rem,60vh)] flex-col overflow-y-auto"
        >
          {contents.map((entry) => (
            <li key={entry.section}>
              <button
                type="button"
                aria-current={entry === current ? "true" : undefined}
                // The part being read is in sight when the menu opens.
                ref={
                  entry === current
                    ? (button) => button?.scrollIntoView({ block: "center" })
                    : undefined
                }
                onClick={() => {
                  onGo(entry.section)
                  // At once, so that the next key is the text's and not the
                  // menu's while it closes.
                  returnTo.current?.focus({ preventScroll: true })
                  onOpenChange(false)
                }}
                className={cn(
                  "w-full rounded-md py-1.5 pr-2 text-left text-xs outline-none hover:bg-muted focus-visible:bg-muted",
                  entry.depth === 0
                    ? "pl-2 font-medium"
                    : "text-muted-foreground",
                  entry.depth === 1 && "pl-5",
                  entry.depth >= 2 && "pl-8",
                  entry === current &&
                    "bg-primary/6 text-foreground dark:bg-primary/18"
                )}
              >
                {entry.title}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
