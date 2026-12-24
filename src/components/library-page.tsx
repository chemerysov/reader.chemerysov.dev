import { cn } from "cn"
import {
  BookOpen,
  FileText,
  FileUp,
  FolderOpen,
  Plus,
  Search,
  Trash2,
} from "lucide-react"
import { type Ref, useImperativeHandle, useRef, useState } from "react"

import { Keys } from "@/components/keys"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { shortcuts } from "@/lib/keyboard"
import { type Entry, removeText, useEntries } from "@/lib/library"

type LibraryPageProps = {
  /** The entry that is open in the reader. */
  current: number | null
  onOpen: (id: number) => void
  onNew: () => void
  /** A file the reader picked, of any kind Reader opens. */
  onFile: (file: File) => void
  /** The open entry was removed from the library. */
  onRemoved: () => void
  /** Why the file picked last could not be opened, until the next is. */
  problem: string | null
  handle: Ref<LibraryHandle>
}

export type LibraryHandle = { pickFile: () => void }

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
export function LibraryPage({
  current,
  onOpen,
  onNew,
  onFile,
  onRemoved,
  problem,
  handle,
}: LibraryPageProps) {
  const entries = useEntries()
  const [query, setQuery] = useState("")
  const [removing, setRemoving] = useState<number | null>(null)
  const file = useRef<HTMLInputElement>(null)
  useImperativeHandle(
    handle,
    () => ({ pickFile: () => file.current?.click() }),
    []
  )
  const wanted = query.trim().toLowerCase()
  const shown = (entries ?? []).filter(
    (entry) =>
      wanted === "" ||
      entry.title.toLowerCase().includes(wanted) ||
      entry.preview.toLowerCase().includes(wanted)
  )

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 pt-8 pb-24 sm:px-6 sm:pt-12">
        <div className="flex flex-wrap items-center justify-between gap-3 px-2">
          <h1 className="text-2xl font-semibold tracking-tight">Library</h1>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="lg"
              className="gap-2 pointer-fine:pr-1.5"
              aria-keyshortcuts={shortcuts.openFile.aria}
              onClick={() => file.current?.click()}
            >
              <span className="flex items-center gap-1">
                <FolderOpen aria-hidden="true" />
                Open a file
              </span>
              <Keys
                shortcut={shortcuts.openFile}
                className="pointer-coarse:hidden"
              />
            </Button>
            <Button
              size="lg"
              className="gap-2 pointer-fine:pr-1.5"
              aria-keyshortcuts={shortcuts.newText.aria}
              onClick={onNew}
            >
              <span className="flex items-center gap-1">
                <Plus aria-hidden="true" />
                New text
              </span>
              <Keys
                shortcut={shortcuts.newText}
                className="bg-primary-foreground/15 text-primary-foreground pointer-coarse:hidden"
              />
            </Button>
            <input
              ref={file}
              type="file"
              // Any file: a list of kinds would keep some systems from
              // offering the ones they have no name for, such as a book.
              hidden
              onChange={(event) => {
                const picked = event.target.files?.[0]
                // The same file can be picked again.
                event.target.value = ""
                if (picked !== undefined) {
                  onFile(picked)
                }
              }}
            />
          </div>
        </div>
        {problem !== null && (
          <p role="alert" className="px-2 text-sm text-destructive">
            {problem}
          </p>
        )}
        {(entries?.length ?? 0) > 5 && (
          <div className="relative px-2">
            <Search
              className="pointer-events-none absolute top-1/2 left-5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
              aria-label="Search the library"
              // iOS zooms into a field with text under 16 px.
              className="h-9 pl-9 max-md:text-base"
            />
          </div>
        )}
        <ul aria-label="Texts" className="flex flex-col gap-0.5 text-xs">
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
        </ul>
        {entries !== null && entries.length === 0 && (
          // The whole of an empty library takes a file, dropped or picked.
          <button
            type="button"
            onClick={() => file.current?.click()}
            className="mx-2 mt-2 flex flex-col items-center gap-1.5 rounded-2xl border border-dashed px-6 py-16 text-center outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <FileUp
              className="mb-2 size-6 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="text-sm text-balance text-foreground">
              Paste text, or{" "}
              <span className="pointer-coarse:hidden">drop a file here</span>
              <span className="pointer-fine:hidden">open a file</span>
            </span>
            <span className="text-xs text-muted-foreground">
              Books, documents, web pages, PDFs, pictures of a page
            </span>
          </button>
        )}
        {entries !== null && entries.length > 0 && shown.length === 0 && (
          <p className="px-2 py-16 text-center text-sm text-muted-foreground">
            No text matches
          </p>
        )}
      </div>
    </div>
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
    <li
      className={cn(
        "group relative flex items-center rounded-lg hover:bg-muted has-focus-visible:bg-muted",
        current && "bg-primary/6"
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-current={current ? "true" : undefined}
        className="flex min-w-0 flex-1 items-center gap-3.5 rounded-lg py-3 pr-2 pl-3 text-left outline-none"
      >
        <Progress read={read} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="line-clamp-1 text-sm font-medium text-foreground">
            {entry.title}
          </span>
          {entry.kind === "pdf" ? (
            <span className="flex items-center gap-1 text-muted-foreground">
              <FileText className="size-3" aria-hidden="true" />
              PDF, {entry.pages} {entry.pages === 1 ? "page" : "pages"}
            </span>
          ) : entry.kind === "book" ? (
            <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
              <BookOpen className="size-3 shrink-0" aria-hidden="true" />
              <span className="line-clamp-1">
                {entry.preview !== "" && `${entry.preview}, `}
                {entry.pages} {entry.pages === 1 ? "part" : "parts"}
              </span>
            </span>
          ) : (
            entry.preview !== "" && (
              <span className="line-clamp-1 text-muted-foreground">
                {entry.preview}
              </span>
            )
          )}
          {/* A phone has no room for it beside the title. */}
          <span className="text-muted-foreground tabular-nums sm:hidden">
            {when(entry.updated)}
          </span>
        </span>
        <span className="shrink-0 text-muted-foreground tabular-nums max-sm:hidden">
          {when(entry.updated)}
        </span>
      </button>
      {removing ? (
        <div className="flex shrink-0 items-center gap-1 pr-2">
          <Button variant="destructive" onClick={onRemove}>
            Remove
          </Button>
          <Button variant="ghost" onClick={onKeep}>
            Keep
          </Button>
        </div>
      ) : (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Remove ${entry.title}`}
          onClick={onAsk}
          className="mr-2 shrink-0 text-muted-foreground pointer-fine:opacity-0 pointer-fine:group-focus-within:opacity-100 pointer-fine:group-hover:opacity-100"
        >
          <Trash2 aria-hidden="true" />
        </Button>
      )}
    </li>
  )
}

// How much of a text was read, as a ring that fills.
function Progress({ read }: { read: number }) {
  return (
    <span className="relative size-5 shrink-0">
      <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5 -rotate-90">
        <circle
          cx="10"
          cy="10"
          r="8"
          fill="none"
          strokeWidth="2.5"
          className="stroke-border"
        />
        {read > 0 && (
          <circle
            cx="10"
            cy="10"
            r="8"
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
            pathLength="100"
            strokeDasharray={`${read} 100`}
            className="stroke-primary"
          />
        )}
      </svg>
      <span className="sr-only">{read}% read</span>
    </span>
  )
}
