import { cn } from "cn"
import {
  FileUp,
  FolderPlus,
  LoaderCircle,
  Search,
  SquarePen,
  X,
} from "lucide-react"
import {
  type DragEvent,
  type MouseEvent,
  type ReactElement,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
} from "react"

import { Keys } from "@/components/keys"
import { LibraryDialog, type Question } from "@/components/library-dialogs"
import { ActionTip, ItemActions, LibraryRow } from "@/components/library-row"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { canMove, type Folder, foldersIn, pathTo, within } from "@/lib/folders"
import { type Item, parentOf } from "@/lib/items"
import {
  hasModifier,
  isEditable,
  keyOf,
  type Shortcut,
  shortcuts,
} from "@/lib/keyboard"
import {
  addFolder,
  type Items,
  moveItems,
  removeItems,
  renameFolder,
  useLibrary,
} from "@/lib/library"
import { hrefOf, isForHere } from "@/lib/router"
import { settings } from "@/lib/settings"

type LibraryPageProps = {
  /** The folder shown, or null for the library's top. */
  folder: number | null
  /** The entry that is open in the reader. */
  current: number | null
  onOpen: (id: number) => void
  /** Shows a folder; `replace` in place of one that is gone. */
  onFolder: (id: number | null, replace?: boolean) => void
  onNew: () => void
  /** Asks for files to open. */
  onPick: () => void
  /** The open entry was removed from the library. */
  onRemoved: () => void
  /** Adds files to a folder, or to the library's top. */
  onFiles: (files: File[], into: number | null) => void
  /** How many of the files being added are in the library. */
  adding: { done: number; of: number } | null
  /** Why the files picked last could not be opened, until the next are. */
  problems: string[]
  handle: Ref<LibraryHandle>
}

export type LibraryHandle = {
  /** Does what a key does in the library; says whether it was such a key. */
  onKey: (event: KeyboardEvent) => boolean
  /** Whether nothing is selected or searched for. */
  isIdle: () => boolean
}

// What a drag of the library's own lines is known by.
const DRAGGED = "application/x-reader-items"

const itemsOf = (items: Item[]): Items => ({
  entries: items.flatMap((item) => ("entry" in item ? [item.entry.id] : [])),
  folders: items.flatMap((item) => ("folder" in item ? [item.folder.id] : [])),
})

/** The texts kept in this browser and their folders, to open, start anew,
 *  put in order or remove. */
export function LibraryPage({
  folder,
  current,
  onOpen,
  onFolder,
  onNew,
  onPick,
  onRemoved,
  onFiles,
  adding,
  problems,
  handle,
}: LibraryPageProps) {
  const library = useLibrary()
  const entries = library?.entries ?? []
  const folders = library?.folders ?? []
  const [query, setQuery] = useState("")
  const [question, setQuestion] = useState<Question | null>(null)

  // Lines are selected from a press of Select until Done, or while any is.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [choosing, setChoosing] = useState(false)
  const lastSelected = useRef<string | null>(null)

  // Each folder starts with nothing selected or searched for.
  const [seen, setSeen] = useState(folder)
  if (seen !== folder) {
    setSeen(folder)
    setQuery("")
    setChoosing(false)
    setSelected(new Set())
  }

  // What is dragged, and the folder it is over.
  const dragged = useRef<Item[]>([])
  const [over, setOver] = useState<number | "top" | null>(null)
  const dragImage = useRef<HTMLDivElement>(null)

  const path = pathTo(folders, folder)
  const here = path.at(-1)
  // An address of a folder that is gone shows the library's top.
  const gone = library !== null && folder !== null && here === undefined
  const leave = useEffectEvent(() => onFolder(null, true))
  useEffect(() => {
    if (gone) {
      leave()
    }
  }, [gone])

  const wanted = query.trim().toLowerCase()
  const searching = wanted !== ""
  // A search looks in the folders of this one too.
  const inside = within(folders, folder)
  const found = (text: string) => text.toLowerCase().includes(wanted)
  const reached = entries.filter((entry) =>
    folder === null ? true : entry.folder != null && inside.has(entry.folder)
  )
  const shownFolders = searching
    ? folders.filter(
        (each) => each.id !== folder && inside.has(each.id) && found(each.name)
      )
    : foldersIn(folders, folder)
  const shownEntries = searching
    ? reached.filter((entry) => found(entry.title) || found(entry.preview))
    : entries.filter((entry) => (entry.folder ?? null) === folder)
  const shown: Item[] = [
    ...shownFolders.map((each) => ({
      key: `folder-${each.id}`,
      name: each.name,
      folder: each,
      count:
        folders.filter((other) => other.parent === each.id).length +
        entries.filter((entry) => entry.folder === each.id).length,
    })),
    ...shownEntries.map((entry) => ({
      key: `text-${entry.id}`,
      name: entry.title,
      entry,
    })),
  ]
  const isEmpty = library !== null && !searching && shown.length === 0
  // Only what is in sight can be acted on.
  const chosen = shown.filter((item) => selected.has(item.key))
  const selecting = choosing || chosen.length > 0

  const placeOf = (item: Item) => {
    const parent = parentOf(item)
    return parent === folder
      ? null
      : pathTo(folders, parent)
          .map((each) => each.name)
          .join(" / ")
  }

  function select(item: Item, range: boolean) {
    const next = new Set(chosen.map((each) => each.key))
    const from = shown.findIndex((each) => each.key === lastSelected.current)
    const to = shown.indexOf(item)
    if (range && from !== -1) {
      // As the one selected last is.
      const on = next.has(shown[from]?.key ?? "")
      for (const each of shown.slice(
        Math.min(from, to),
        Math.max(from, to) + 1
      )) {
        if (on) {
          next.add(each.key)
        } else {
          next.delete(each.key)
        }
      }
    } else {
      if (!next.delete(item.key)) {
        next.add(item.key)
      }
    }
    lastSelected.current = item.key
    setSelected(next)
  }
  function done() {
    setChoosing(false)
    setSelected(new Set())
    lastSelected.current = null
  }
  const every = chosen.length === shown.length
  const selectAll = () =>
    setSelected(new Set(every ? [] : shown.map((item) => item.key)))

  async function move(items: Item[], to: number | null | { named: string }) {
    setQuestion(null)
    done()
    await moveItems(
      itemsOf(items),
      typeof to === "object" && to !== null
        ? await addFolder(to.named, folder)
        : to
    )
  }
  async function remove(items: Item[]) {
    setQuestion(null)
    done()
    // The folder shown is removed with what is in it, from inside it.
    const { parent = null } = here ?? {}
    if (items.some((item) => "folder" in item && item.folder.id === folder)) {
      onFolder(parent, true)
    }
    const removed = await removeItems(itemsOf(items))
    if (current !== null && removed.includes(current)) {
      onRemoved()
    }
  }
  function name(given: string) {
    if (question?.kind === "rename") {
      void renameFolder(question.folder.id, given)
    } else {
      void addFolder(given, folder)
    }
    setQuestion(null)
  }
  // A reader who asked not to be asked again is not.
  function askRemoval(items: Item[]) {
    if (settings.get().askRemove) {
      setQuestion({ kind: "remove", items })
    } else {
      void remove(items)
    }
  }
  function ask(item: Item, asked: "rename" | "move" | "remove") {
    if (asked === "remove") {
      askRemoval([item])
    } else if (asked === "move") {
      setQuestion({ kind: "move", items: [item] })
    } else if ("folder" in item) {
      setQuestion({ kind: "rename", folder: item.folder })
    }
  }

  // Lines, and files from outside, are dragged onto a folder, or onto one of
  // the way above.
  function drag(event: DragEvent, item: Item) {
    dragged.current = chosen.includes(item) ? chosen : [item]
    event.dataTransfer.effectAllowed = "move"
    event.dataTransfer.setData(DRAGGED, "")
    const image = dragImage.current
    if (image !== null) {
      image.textContent =
        dragged.current.length === 1
          ? item.name
          : `${dragged.current.length} items`
      event.dataTransfer.setDragImage(image, -12, -8)
    }
  }
  const dropIn = (to: number | null) => ({
    onDragOver(event: DragEvent) {
      if (event.dataTransfer.types.includes("Files")) {
        event.preventDefault()
        setOver(to ?? "top")
      } else if (
        event.dataTransfer.types.includes(DRAGGED) &&
        dragged.current.every(
          (item) => !("folder" in item) || canMove(folders, item.folder.id, to)
        )
      ) {
        event.preventDefault()
        event.dataTransfer.dropEffect = "move"
        setOver(to ?? "top")
      }
    },
    onDragLeave(event: DragEvent) {
      if (
        !(event.relatedTarget instanceof Node) ||
        !event.currentTarget.contains(event.relatedTarget)
      ) {
        setOver(null)
      }
    },
    onDrop(event: DragEvent) {
      setOver(null)
      const files = [...event.dataTransfer.files]
      if (files.length > 0) {
        event.preventDefault()
        // Not opened as well, as files dropped beside a folder are.
        event.stopPropagation()
        onFiles(files, to)
      } else if (event.dataTransfer.types.includes(DRAGGED)) {
        event.preventDefault()
        void move(dragged.current, to)
      }
    },
  })

  useImperativeHandle(handle, () => ({
    isIdle: () => !selecting && query === "",
    onKey(event) {
      if (event.key === "Escape") {
        if (selecting) {
          done()
        }
        return selecting
      }
      if (isEditable(event.target)) {
        return false
      }
      const key = keyOf(event)
      if (hasModifier(event) && !event.shiftKey && !event.altKey) {
        if (key === "a" && shown.length > 0) {
          setSelected(new Set(shown.map((item) => item.key)))
          return true
        }
        return false
      }
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return false
      }
      if (key === "n" && event.shiftKey) {
        setQuestion({ kind: "new" })
        return true
      }
      if (key === "x" && shown.length > 0) {
        if (selecting) {
          done()
        } else {
          setChoosing(true)
        }
        return true
      }
      if (chosen.length > 0) {
        if (key === "m") {
          setQuestion({ kind: "move", items: chosen })
          return true
        }
        if (key === "Backspace" || key === "Delete") {
          askRemoval(chosen)
          return true
        }
      }
      return false
    },
  }))

  const crumb = (to: number | null, label: string) => (
    <a
      href={hrefOf({ view: "library", folder: to })}
      onClick={(event: MouseEvent) => {
        if (isForHere(event)) {
          event.preventDefault()
          onFolder(to)
        }
      }}
      className={cn(
        "rounded-md px-1.5 py-0.5 wrap-anywhere outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30",
        over === (to ?? "top") && "bg-primary/14 ring-2 ring-primary/50"
      )}
      {...dropIn(to)}
    >
      {label}
    </a>
  )

  return (
    // Two quick taps select two lines, where Safari would wait for a zoom.
    <div className="relative h-full touch-manipulation">
      {/* Made anew for each folder, which opens at its top. */}
      <div key={folder} className="h-full overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 pt-8 pb-28 sm:px-6 sm:pt-12">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 px-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              {here !== undefined && (
                <nav
                  aria-label="Folders above"
                  className="-ml-1.5 flex flex-wrap items-center gap-0.5 text-xs text-muted-foreground"
                >
                  {crumb(null, "Library")}
                  {path.slice(0, -1).map((each) => (
                    <span key={each.id} className="contents">
                      <span aria-hidden="true">/</span>
                      {crumb(each.id, each.name)}
                    </span>
                  ))}
                </nav>
              )}
              <div className="flex items-center gap-1.5">
                <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">
                  {here?.name ?? "Library"}
                </h1>
                {here !== undefined && (
                  <ItemActions
                    name={here.name}
                    onRename={() =>
                      setQuestion({ kind: "rename", folder: here })
                    }
                    onMove={() =>
                      setQuestion({ kind: "move", items: [asItem(here)] })
                    }
                    onRemove={() => askRemoval([asItem(here)])}
                  />
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {shown.length > 0 && (
                <Hint label="Select" shortcut={shortcuts.select}>
                  <Button
                    variant="ghost"
                    size="lg"
                    aria-pressed={selecting}
                    aria-keyshortcuts={shortcuts.select.aria}
                    onClick={() => (selecting ? done() : setChoosing(true))}
                    className={cn(selecting && "bg-muted")}
                  >
                    Select
                  </Button>
                </Hint>
              )}
              <Hint label="New folder" shortcut={shortcuts.newFolder}>
                <Button
                  variant="outline"
                  size="icon-lg"
                  aria-label="New folder"
                  aria-keyshortcuts={shortcuts.newFolder.aria}
                  onClick={() => setQuestion({ kind: "new" })}
                >
                  <FolderPlus aria-hidden="true" />
                </Button>
              </Hint>
              <Button
                variant="outline"
                size="lg"
                className="gap-2 pointer-fine:pr-1.5"
                aria-keyshortcuts={shortcuts.openFile.aria}
                onClick={onPick}
              >
                <span className="flex items-center gap-1">
                  <FileUp aria-hidden="true" />
                  Open files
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
                  <SquarePen aria-hidden="true" />
                  New text
                </span>
                <Keys
                  shortcut={shortcuts.newText}
                  className="bg-primary-key text-primary-foreground pointer-coarse:hidden"
                />
              </Button>
            </div>
          </div>
          {adding !== null && (
            <output className="flex items-center gap-2 px-2 text-sm text-muted-foreground tabular-nums">
              <LoaderCircle
                className="size-4 animate-spin"
                aria-hidden="true"
              />
              Adding {Math.min(adding.done + 1, adding.of)} of {adding.of}
            </output>
          )}
          {problems.length > 0 && (
            <ul
              role="alert"
              className="flex flex-col gap-1 px-2 text-sm text-destructive"
            >
              {problems.map((problem) => (
                <li key={problem} className="wrap-anywhere">
                  {problem}
                </li>
              ))}
            </ul>
          )}
          {(searching || reached.length > 5) && (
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
                aria-label={`Search ${here === undefined ? "the library" : here.name}`}
                // iOS zooms into a field with text under 16 px.
                className="h-9 pl-9 max-md:text-base"
              />
            </div>
          )}
          {/* A press with Shift, which selects lines, would select words. */}
          <ul
            aria-label="Texts"
            className="flex flex-col gap-0.5 text-xs select-none"
          >
            {shown.map((item) => (
              <LibraryRow
                key={item.key}
                item={item}
                place={searching ? placeOf(item) : null}
                current={"entry" in item && item.entry.id === current}
                selected={selected.has(item.key)}
                selecting={selecting}
                over={"folder" in item && over === item.folder.id}
                onOpen={() =>
                  "entry" in item
                    ? onOpen(item.entry.id)
                    : onFolder(item.folder.id)
                }
                onSelect={(range) => select(item, range)}
                onAsk={(asked) => ask(item, asked)}
                onDragStart={(event) => drag(event, item)}
                onDragEnd={() => setOver(null)}
                {...("folder" in item && { drop: dropIn(item.folder.id) })}
              />
            ))}
          </ul>
          {isEmpty && (
            // The whole of an empty library or folder takes files, dropped
            // or picked.
            <button
              type="button"
              onClick={onPick}
              className="mx-2 mt-2 flex flex-col items-center gap-1.5 rounded-2xl border border-dashed px-6 py-16 text-center outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <FileUp
                className="mb-2 size-6 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="text-sm text-balance text-foreground">
                Paste text, or{" "}
                <span className="pointer-coarse:hidden">drop files here</span>
                <span className="pointer-fine:hidden">open files</span>
              </span>
              <span className="text-xs text-muted-foreground">
                Books, documents, web pages, PDFs, pictures of a page
              </span>
            </button>
          )}
          {searching && shown.length === 0 && (
            <p className="px-2 py-16 text-center text-sm text-muted-foreground">
              Nothing matches
            </p>
          )}
        </div>
      </div>
      {selecting && (
        // What can be done with what is selected, where the player's bar is
        // over a text.
        <div className="pointer-events-none absolute inset-x-0 bottom-6 z-20 flex justify-center px-4">
          <div
            role="toolbar"
            aria-label="Selected"
            className="pointer-events-auto flex animate-in items-center gap-1 rounded-xl border bg-popover/90 p-1.5 shadow-lg shadow-black/5 backdrop-blur-md duration-200 fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none dark:shadow-black/40"
          >
            <output className="py-1 pr-3 pl-2 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
              {chosen.length} selected
            </output>
            <Hint
              label={every ? "Select none" : "Select all"}
              shortcut={shortcuts.selectAll}
            >
              <Button variant="ghost" size="lg" onClick={selectAll}>
                {every ? "None" : "All"}
              </Button>
            </Hint>
            <Hint label="Move" shortcut={shortcuts.move}>
              <Button
                variant="ghost"
                size="lg"
                disabled={chosen.length === 0}
                aria-keyshortcuts={shortcuts.move.aria}
                onClick={() => setQuestion({ kind: "move", items: chosen })}
              >
                Move
              </Button>
            </Hint>
            <Hint label="Remove" shortcut={shortcuts.remove}>
              <Button
                variant="ghost"
                size="lg"
                disabled={chosen.length === 0}
                aria-keyshortcuts={shortcuts.remove.aria}
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => askRemoval(chosen)}
              >
                Remove
              </Button>
            </Hint>
            <Hint label="Done" shortcut={shortcuts.stop}>
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label="Done"
                onClick={done}
              >
                <X aria-hidden="true" />
              </Button>
            </Hint>
          </div>
        </div>
      )}
      {/* What a drag shows under the pointer, out of sight until then. */}
      <div
        ref={dragImage}
        aria-hidden="true"
        className="pointer-events-none fixed -top-96 left-0 max-w-64 truncate rounded-lg border bg-popover px-3 py-1.5 text-xs font-medium"
      />
      <ActionTip />
      <LibraryDialog
        question={question}
        entries={entries}
        folders={folders}
        onClose={() => setQuestion(null)}
        onName={name}
        onMove={(to) => {
          if (question?.kind === "move") {
            void move(question.items, to)
          }
        }}
        onRemove={() => {
          if (question?.kind === "remove") {
            void remove(question.items)
          }
        }}
      />
    </div>
  )
}

/** The folder shown, as a line of the library is asked about. */
const asItem = (folder: Folder): Item => ({
  key: `folder-${folder.id}`,
  name: folder.name,
  folder,
  count: 0,
})

function Hint({
  label,
  shortcut,
  children,
}: {
  label: string
  shortcut: Shortcut
  children: ReactElement
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>
        {label} <Keys shortcut={shortcut} />
      </TooltipContent>
    </Tooltip>
  )
}
