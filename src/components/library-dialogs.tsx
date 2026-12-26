import { cn } from "cn"
import { Folder as FolderIcon, FolderPlus, LibraryBig } from "lucide-react"
import { type SyntheticEvent, useId, useRef, useState } from "react"

import { type Item, parentOf } from "@/lib/items"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { canMove, type Folder, treeOf, within } from "@/lib/folders"
import type { Entry } from "@/lib/library"
import { settings } from "@/lib/settings"

/** What is asked of the reader before the library changes. */
export type Question =
  | { kind: "new" }
  | { kind: "rename"; folder: Folder }
  | { kind: "move"; items: Item[] }
  | { kind: "remove"; items: Item[] }

type LibraryDialogProps = {
  question: Question | null
  entries: Entry[]
  folders: Folder[]
  onClose: () => void
  onName: (name: string) => void
  /** Moves what was asked about there, or to a new folder of that name. */
  onMove: (to: number | null | { named: string }) => void
  onRemove: () => void
}

/** The one dialog of the library, for whichever question is open. */
export function LibraryDialog({
  question,
  entries,
  folders,
  onClose,
  onName,
  onMove,
  onRemove,
}: LibraryDialogProps) {
  // What was asked last is shown while the dialog closes.
  const [asked, setAsked] = useState(question)
  const [never, setNever] = useState(false)
  const keep = useRef<HTMLButtonElement>(null)
  const neverId = useId()
  if (question !== null && question !== asked) {
    setAsked(question)
    setNever(false)
  }
  return (
    <Dialog
      open={question !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <DialogContent
        showCloseButton={asked?.kind === "move"}
        initialFocus={asked?.kind === "remove" ? keep : true}
        className="sm:max-w-sm"
      >
        {asked?.kind === "new" && (
          <NameForm title="New folder" action="Create" onName={onName} />
        )}
        {asked?.kind === "rename" && (
          <NameForm
            key={asked.folder.id}
            title="Rename folder"
            action="Rename"
            name={asked.folder.name}
            onName={onName}
          />
        )}
        {asked?.kind === "move" && (
          <MoveList items={asked.items} folders={folders} onMove={onMove} />
        )}
        {asked?.kind === "remove" && (
          <>
            <DialogHeader>
              <DialogTitle className="text-base">
                {removalOf(asked.items)}
              </DialogTitle>
              <DialogDescription className="wrap-anywhere">
                {lossOf(asked.items, entries, folders)}
              </DialogDescription>
            </DialogHeader>
            <label
              htmlFor={neverId}
              className="flex w-fit items-center gap-2 text-sm"
            >
              <Checkbox
                id={neverId}
                className="border-foreground/45"
                checked={never}
                onCheckedChange={setNever}
              />
              Don’t ask again
            </label>
            <DialogFooter>
              <Button ref={keep} variant="outline" size="lg" onClick={onClose}>
                Keep
              </Button>
              <Button
                variant="destructive"
                size="lg"
                onClick={() => {
                  if (never) {
                    settings.set({ askRemove: false })
                  }
                  onRemove()
                }}
              >
                Remove
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** The question a removal asks. */
function removalOf(items: Item[]): string {
  const [first] = items
  if (first === undefined || items.length > 1) {
    return `Remove ${items.length} items?`
  }
  if ("folder" in first) {
    return "Remove this folder?"
  }
  const { kind } = first.entry
  return `Remove this ${kind === "pdf" ? "PDF" : (kind ?? "text")}?`
}

/** What a removal removes: a name, and the texts that go with a folder. */
function lossOf(items: Item[], entries: Entry[], folders: Folder[]): string {
  const gone = new Set(
    items.flatMap((item) =>
      "folder" in item ? [...within(folders, item.folder.id)] : []
    )
  )
  const inside = entries.filter(
    (entry) => entry.folder != null && gone.has(entry.folder)
  ).length
  const texts = `${inside} ${inside === 1 ? "text" : "texts"}`
  const [first] = items
  if (items.length === 1 && first !== undefined) {
    return inside === 0 ? first.name : `${first.name}, and ${texts} in it`
  }
  const names = items.map((item) => item.name)
  const listed =
    names.length > 3
      ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`
      : names.join(", ")
  return inside === 0 ? listed : `${listed}, and ${texts} in the folders`
}

function NameForm({
  title,
  action,
  name = "",
  onName,
}: {
  title: string
  action: string
  name?: string
  onName: (name: string) => void
}) {
  const [typed, setTyped] = useState(name)
  const submit = (event: SyntheticEvent) => {
    event.preventDefault()
    if (typed.trim() !== "") {
      onName(typed)
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="text-base">{title}</DialogTitle>
      </DialogHeader>
      <Input
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onFocus={(event) => event.target.select()}
        placeholder="Name"
        aria-label="Name of the folder"
        maxLength={80}
        autoComplete="off"
        // iOS zooms into a field with text under 16 px.
        className="h-9 max-md:text-base"
      />
      <DialogFooter>
        <Button type="submit" size="lg" disabled={typed.trim() === ""}>
          {action}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** The library's folders, each a press away from holding what is moved. */
function MoveList({
  items,
  folders,
  onMove,
}: {
  items: Item[]
  folders: Folder[]
  onMove: LibraryDialogProps["onMove"]
}) {
  const [naming, setNaming] = useState(false)
  if (naming) {
    return (
      <NameForm
        title="New folder"
        action="Create and move"
        onName={(named) => onMove({ named })}
      />
    )
  }
  // Where everything is already, and what a folder holds, are no way to go.
  const isClosed = (to: number | null) =>
    items.every((item) => parentOf(item) === to) ||
    items.some(
      (item) => "folder" in item && !canMove(folders, item.folder.id, to)
    )
  const places = [
    { id: null, name: "Library", depth: 0 },
    ...treeOf(folders).map(({ folder, depth }) => ({
      id: folder.id,
      name: folder.name,
      depth: depth + 1,
    })),
  ]
  const [first] = items
  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle className="text-base">Move to</DialogTitle>
        <DialogDescription className="line-clamp-2 wrap-anywhere">
          {items.length === 1 ? first?.name : `${items.length} items`}
        </DialogDescription>
      </DialogHeader>
      <ul
        aria-label="Folders"
        className="-mx-2 flex max-h-[min(24rem,50vh)] flex-col overflow-y-auto"
      >
        {places.map((place) => (
          <li key={place.id ?? "top"}>
            <button
              type="button"
              disabled={isClosed(place.id)}
              onClick={() => onMove(place.id)}
              // Set through the CSSOM, which the content policy allows.
              style={{
                paddingLeft: `${0.5 + Math.min(place.depth, 8) * 1.25}rem`,
              }}
              className={cn(
                "flex w-full items-center gap-2 rounded-md py-2 pr-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted disabled:pointer-events-none disabled:opacity-45"
              )}
            >
              {place.id === null ? (
                <LibraryBig className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <FolderIcon
                  className="size-4 shrink-0 fill-primary/15 text-primary"
                  aria-hidden="true"
                />
              )}
              <span className="line-clamp-1 wrap-anywhere">{place.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <DialogFooter className="sm:justify-start">
        <Button variant="outline" size="lg" onClick={() => setNaming(true)}>
          <FolderPlus aria-hidden="true" />
          New folder
        </Button>
      </DialogFooter>
    </>
  )
}
