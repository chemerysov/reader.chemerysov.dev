import { cn } from "cn"
import { type RefObject, useEffect, useState } from "react"

import { Keys } from "@/components/keys"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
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
import type { PdfDocument } from "@/pdf/document"
import type { OutlineEntry } from "@/pdf/engine"

type PageMenuProps = {
  doc: PdfDocument
  /** The page in the middle of the view, counted from 0. */
  page: number
  open: boolean
  onOpenChange: (open: boolean) => void
  onGo: (page: number) => void
  /** What has the focus once the menu closes: the document. */
  returnTo: RefObject<HTMLElement | null>
}

/**
 * Where in a document the reader is, and the way to any other part of it: a
 * page by its number, or an entry of the document's own table of contents.
 */
export function PageMenu({
  doc,
  page,
  open,
  onOpenChange,
  onGo,
  returnTo,
}: PageMenuProps) {
  const [typed, setTyped] = useState("")
  // The table of contents of the document it was read from.
  const [read, setRead] = useState<{
    doc: PdfDocument
    entries: OutlineEntry[]
  } | null>(null)
  const outline = read?.doc === doc ? read.entries : null

  useEffect(() => {
    let wanted = true
    void doc.outline().then((entries) => {
      if (wanted) {
        setRead({ doc, entries })
      }
    })
    return () => {
      wanted = false
    }
  }, [doc])

  function go(to: number) {
    onGo(Math.max(0, Math.min(to, doc.pages - 1)))
    // At once, so that the next key is the document's and not the menu's
    // while it closes.
    returnTo.current?.focus({ preventScroll: true })
    onOpenChange(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(wanted) => {
        setTyped("")
        onOpenChange(wanted)
      }}
    >
      <Tooltip>
        <PopoverTrigger
          render={
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  aria-label={`Page ${page + 1} of ${doc.pages}`}
                  aria-keyshortcuts={shortcuts.pages.aria}
                  className="px-2 text-xs text-muted-foreground tabular-nums"
                />
              }
            />
          }
        >
          <span aria-hidden="true">
            {page + 1} / {doc.pages}
          </span>
        </PopoverTrigger>
        <TooltipContent side="bottom">
          Pages <Keys shortcut={shortcuts.pages} />
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        align="end"
        className="w-72 gap-2 p-2"
        finalFocus={returnTo}
      >
        <form
          className="flex items-center gap-2 px-1 text-sm"
          onSubmit={(event) => {
            event.preventDefault()
            const wanted = Number.parseInt(typed, 10)
            if (Number.isInteger(wanted)) {
              go(wanted - 1)
            }
          }}
        >
          <label htmlFor="page-number">Page</label>
          <Input
            id="page-number"
            inputMode="numeric"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder={String(page + 1)}
            autoComplete="off"
            // iOS zooms into a field with text under 16 px.
            className="h-8 w-20 text-center tabular-nums max-md:text-base"
          />
          <span className="text-muted-foreground">of {doc.pages}</span>
        </form>
        {outline !== null && outline.length > 0 && (
          <ul
            aria-label="Contents"
            className="-mx-0.5 flex max-h-[min(24rem,55vh)] flex-col overflow-y-auto border-t pt-2"
          >
            {outline.map((entry, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- A table of contents never changes order.
              <li key={index}>
                <button
                  type="button"
                  onClick={() =>
                    void entry.page().then((to) => {
                      if (to !== null) {
                        go(to)
                      }
                    })
                  }
                  className={cn(
                    "w-full rounded-md py-1.5 pr-2 text-left text-xs outline-none hover:bg-muted focus-visible:bg-muted",
                    entry.depth === 0
                      ? "pl-2 font-medium"
                      : "text-muted-foreground",
                    entry.depth === 1 && "pl-5",
                    entry.depth >= 2 && "pl-8"
                  )}
                >
                  {entry.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}
