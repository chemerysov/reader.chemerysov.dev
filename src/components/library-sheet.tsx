import { cn } from "cn"
import { FilePlus2, FolderOpen, Search, Trash2 } from "lucide-react"
import { useRef, useState } from "react"

import { Keys } from "@/components/keys"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { shortcuts } from "@/lib/keyboard"
import { type Entry, removeText, useEntries } from "@/lib/library"
import { useSettings } from "@/lib/settings"

type LibrarySheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The entry that is open in the reader. */
  current: number | null
  onOpen: (id: number) => void
  onNew: () => void
  /** A text read from a file the reader picked. */
  onImport: (text: string) => void
  /** The open entry was removed from the library. */
  onRemoved: () => void
}

const day = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
})
const year = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
})
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: "short" })

function when(time: number): string {
  const date = new Date(time)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) {
    return clock.format(date)
  }
  return (date.getFullYear() === now.getFullYear() ? day : year).format(date)
}

/** The texts kept in this browser, to open, start anew or remove. */
export function LibrarySheet({
  open,
  onOpenChange,
  current,
  onOpen,
  onNew,
  onImport,
  onRemoved,
}: LibrarySheetProps) {
  const entries = useEntries()
  const { keepTexts } = useSettings()
  const [query, setQuery] = useState("")
  const [removing, setRemoving] = useState<number | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const wanted = query.trim().toLowerCase()
  const shown = (entries ?? []).filter(
    (entry) =>
      wanted === "" ||
      entry.title.toLowerCase().includes(wanted) ||
      entry.preview.toLowerCase().includes(wanted)
  )

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="gap-0 sm:max-w-sm">
        <SheetHeader>
          <SheetTitle>Library</SheetTitle>
          <SheetDescription>
            {keepTexts
              ? "The texts you read are kept in this browser, and nowhere else."
              : "Keeping texts is off in the settings; these are the ones kept before."}
          </SheetDescription>
        </SheetHeader>
        <div className="flex gap-1.5 px-4 pb-3">
          <Button
            variant="outline"
            className="flex-1 justify-between pointer-fine:pr-1"
            aria-keyshortcuts={shortcuts.newText.aria}
            onClick={onNew}
          >
            <span className="flex items-center gap-1.5">
              <FilePlus2 aria-hidden="true" />
              New text
            </span>
            <Keys
              shortcut={shortcuts.newText}
              className="pointer-coarse:hidden"
            />
          </Button>
          <Button variant="outline" onClick={() => file.current?.click()}>
            <FolderOpen aria-hidden="true" />
            Open a file
          </Button>
          <input
            ref={file}
            type="file"
            accept=".txt,.md,.markdown,text/plain,text/markdown"
            hidden
            onChange={(event) => {
              const picked = event.target.files?.[0]
              // The same file can be picked again.
              event.target.value = ""
              if (picked !== undefined) {
                void picked.text().then(onImport)
              }
            }}
          />
        </div>
        {(entries?.length ?? 0) > 5 && (
          <div className="relative px-4 pb-3">
            <Search
              className="pointer-events-none absolute top-2 left-6.5 size-3 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
              aria-label="Search the library"
              className="pl-7"
            />
          </div>
        )}
        <ul className="min-h-0 flex-1 overflow-y-auto border-t">
          {shown.map((entry) => (
            <Row
              key={entry.id}
              entry={entry}
              current={entry.id === current}
              removing={removing === entry.id}
              onOpen={() => onOpen(entry.id)}
              onAsk={() => setRemoving(entry.id)}
              onKeep={() => setRemoving(null)}
              onRemove={() => {
                setRemoving(null)
                void removeText(entry.id)
                if (entry.id === current) {
                  onRemoved()
                }
              }}
            />
          ))}
          {entries !== null && shown.length === 0 && (
            <li className="px-4 py-6 text-center text-muted-foreground">
              {entries.length === 0
                ? "Nothing yet. Paste a text and it appears here."
                : "No text matches."}
            </li>
          )}
        </ul>
      </SheetContent>
    </Sheet>
  )
}

function Row({
  entry,
  current,
  removing,
  onOpen,
  onAsk,
  onKeep,
  onRemove,
}: {
  entry: Entry
  current: boolean
  removing: boolean
  onOpen: () => void
  onAsk: () => void
  onKeep: () => void
  onRemove: () => void
}) {
  const read = Math.round(entry.progress * 100)
  return (
    <li className={cn("group relative border-b", current && "bg-primary/6")}>
      <button
        type="button"
        onClick={onOpen}
        aria-current={current ? "true" : undefined}
        className="flex w-full flex-col gap-0.5 px-4 py-2.5 pr-11 text-left outline-none hover:bg-muted focus-visible:bg-muted"
      >
        <span className="line-clamp-1 font-medium text-foreground">
          {entry.title}
        </span>
        {entry.preview !== "" && (
          <span className="line-clamp-2 text-muted-foreground">
            {entry.preview}
          </span>
        )}
        <span className="text-[0.6875rem] text-muted-foreground/80 tabular-nums">
          {when(entry.updated)}
          {read > 0 && ` · ${read}% read`}
        </span>
      </button>
      {removing ? (
        <div className="absolute inset-y-0 right-2 flex items-center gap-1 bg-popover pl-2">
          <Button variant="destructive" size="sm" onClick={onRemove}>
            Remove
          </Button>
          <Button variant="ghost" size="sm" onClick={onKeep}>
            Keep
          </Button>
        </div>
      ) : (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${entry.title}`}
          onClick={onAsk}
          className="absolute top-2 right-2 text-muted-foreground pointer-fine:opacity-0 pointer-fine:group-focus-within:opacity-100 pointer-fine:group-hover:opacity-100"
        >
          <Trash2 aria-hidden="true" />
        </Button>
      )}
    </li>
  )
}
