import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import { cn } from "cn"
import {
  BookOpen,
  CircleCheck,
  Ellipsis,
  FileText,
  Folder as FolderIcon,
  FolderInput,
  Pencil,
  Trash2,
} from "lucide-react"
import type { DragEvent, MouseEvent } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Item } from "@/lib/items"
import type { Entry } from "@/lib/library"
import { hrefOf, isForHere } from "@/lib/router"

/** What can be asked of a line, or of all that are selected. */
export type Asked = "rename" | "move" | "remove"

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

type LibraryRowProps = {
  item: Item
  /** The folder it is in, named where a search has found it elsewhere. */
  place: string | null
  /** It is the text open in the reader. */
  current: boolean
  selected: boolean
  /** Lines are being selected, so a press selects. */
  selecting: boolean
  /** What is dragged would be dropped in it. */
  over: boolean
  onOpen: () => void
  /** `range` with everything since the line selected last. */
  onSelect: (range: boolean) => void
  onAsk: (asked: Asked) => void
  onDragStart: (event: DragEvent) => void
  onDragEnd: () => void
  /** Takes what is dropped on a folder. */
  drop?: {
    onDragOver: (event: DragEvent) => void
    onDragLeave: (event: DragEvent) => void
    onDrop: (event: DragEvent) => void
  }
}

export function LibraryRow({
  item,
  place,
  current,
  selected,
  selecting,
  over,
  onOpen,
  onSelect,
  onAsk,
  onDragStart,
  onDragEnd,
  drop,
}: LibraryRowProps) {
  const updated = "entry" in item ? when(item.entry.updated) : null
  return (
    <li
      className={cn(
        "group relative flex items-center rounded-lg hover:bg-muted has-focus-visible:bg-muted",
        current && "bg-primary/6 dark:bg-primary/12",
        selected &&
          "bg-primary/10 hover:bg-primary/14 dark:bg-primary/22 dark:hover:bg-primary/28",
        over && "bg-primary/14 ring-2 ring-primary/50"
      )}
      {...drop}
    >
      {/* Over the ring or the folder's sign, which gives way to it under a
          mouse, or on any screen once lines are being selected. */}
      <Checkbox
        checked={selected}
        aria-label={`Select ${item.name}`}
        onClick={(event) => onSelect(event.shiftKey)}
        className={cn(
          "absolute left-3.5 z-10 size-4 border-foreground/45 bg-background",
          !selecting &&
            "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:hidden"
        )}
      />
      <a
        href={hrefOf(
          "entry" in item
            ? { view: "text", id: item.entry.id }
            : { view: "library", folder: item.folder.id }
        )}
        aria-current={current ? "true" : undefined}
        onClick={(event: MouseEvent) => {
          if (selecting) {
            event.preventDefault()
            onSelect(event.shiftKey)
          } else if (isForHere(event)) {
            event.preventDefault()
            onOpen()
          }
        }}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        className="flex min-w-0 flex-1 items-center gap-3.5 rounded-lg py-3 pr-2 pl-3 text-left outline-none"
      >
        <span
          className={cn(
            "size-5 shrink-0",
            selecting
              ? "invisible"
              : "pointer-fine:group-hover:opacity-0 pointer-fine:group-has-[[role=checkbox]:focus-visible]:opacity-0"
          )}
        >
          {"entry" in item ? (
            <Progress read={Math.round(item.entry.progress * 100)} />
          ) : (
            <FolderIcon
              className="size-5 fill-primary/15 text-primary"
              aria-hidden="true"
            />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="line-clamp-1 text-sm font-medium wrap-anywhere text-foreground">
            {item.name}
          </span>
          {"entry" in item ? (
            <Details entry={item.entry} />
          ) : (
            <span className="text-muted-foreground">
              {item.count === 0
                ? "Empty"
                : `${item.count} ${item.count === 1 ? "item" : "items"}`}
            </span>
          )}
          {place !== null && (
            <span className="flex items-center gap-1 text-muted-foreground">
              <FolderIcon className="size-3 shrink-0" aria-hidden="true" />
              <span className="line-clamp-1">{place}</span>
            </span>
          )}
          {/* A phone has no room for it beside the title. */}
          {updated !== null && (
            <span className="text-muted-foreground tabular-nums sm:hidden">
              {updated}
            </span>
          )}
        </span>
        {updated !== null && (
          <span className="shrink-0 text-muted-foreground tabular-nums max-sm:hidden">
            {updated}
          </span>
        )}
      </a>
      <ItemActions
        name={item.name}
        onRename={"folder" in item ? () => onAsk("rename") : undefined}
        onSelect={() => onSelect(false)}
        onMove={() => onAsk("move")}
        onRemove={() => onAsk("remove")}
        className={cn("mr-2", selecting && "invisible")}
      />
    </li>
  )
}

/** What a text is, under its title. */
function Details({ entry }: { entry: Entry }) {
  if (entry.kind === "pdf") {
    return (
      <span className="flex items-center gap-1 text-muted-foreground">
        <FileText className="size-3" aria-hidden="true" />
        PDF, {entry.pages} {entry.pages === 1 ? "page" : "pages"}
      </span>
    )
  }
  if (entry.kind === "book") {
    return (
      <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
        <BookOpen className="size-3 shrink-0" aria-hidden="true" />
        <span className="line-clamp-1">
          {entry.preview !== "" && `${entry.preview}, `}
          {entry.pages} {entry.pages === 1 ? "part" : "parts"}
        </span>
      </span>
    )
  }
  return entry.preview === "" ? null : (
    <span className="line-clamp-1 text-muted-foreground">{entry.preview}</span>
  )
}

// One tooltip for the actions of every line, however many there are.
const actionTip = TooltipPrimitive.createHandle<string>()

export function ActionTip() {
  return (
    <TooltipPrimitive.Root handle={actionTip}>
      {({ payload }) => <TooltipContent>{payload}</TooltipContent>}
    </TooltipPrimitive.Root>
  )
}

/**
 * What can be done with one text or folder: in sight where there is room for
 * it, else in a menu.
 */
export function ItemActions({
  name,
  onRename,
  onSelect,
  onMove,
  onRemove,
  className,
}: {
  name: string
  onRename?: (() => void) | undefined
  onSelect?: () => void
  onMove: () => void
  onRemove: () => void
  className?: string
}) {
  const actions = [
    { label: "Rename", icon: Pencil, act: onRename },
    { label: "Select", icon: CircleCheck, act: onSelect },
    { label: "Move", icon: FolderInput, act: onMove },
    { label: "Remove", icon: Trash2, act: onRemove, destructive: true },
  ].filter((action) => action.act !== undefined)
  return (
    <div className={cn("flex shrink-0 text-muted-foreground", className)}>
      {actions.map(({ label, icon: Icon, act, destructive }) => (
        <TooltipTrigger
          key={label}
          handle={actionTip}
          payload={label}
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${label} ${name}`}
              onClick={act}
              className={cn(
                "max-md:hidden pointer-coarse:size-9",
                destructive &&
                  "hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20"
              )}
            />
          }
        >
          <Icon aria-hidden="true" />
        </TooltipTrigger>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Actions for ${name}`}
              className="md:hidden"
            />
          }
        >
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-36">
          {actions.map(({ label, icon: Icon, act, destructive }) => (
            <DropdownMenuItem
              key={label}
              variant={destructive ? "destructive" : "default"}
              onClick={act}
            >
              <Icon aria-hidden="true" />
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

// How much of a text was read, as a ring that fills.
function Progress({ read }: { read: number }) {
  return (
    <span className="relative block size-5">
      <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5 -rotate-90">
        <circle
          cx="10"
          cy="10"
          r="8"
          fill="none"
          strokeWidth="2.5"
          className="stroke-foreground/15 dark:stroke-foreground/35"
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
