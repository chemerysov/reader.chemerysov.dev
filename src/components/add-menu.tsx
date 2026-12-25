import { cn } from "cn"
import { FileUp, Plus, SquarePen } from "lucide-react"

import { Keys } from "@/components/keys"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { shortcuts } from "@/lib/keyboard"

type AddMenuProps = {
  /** Not seen and not reached, though it keeps its place. */
  hidden: boolean
  onNew: () => void
  onPick: () => void
}

/** What can be added to the library: a text to write or paste, or files. */
export function AddMenu({ hidden, onNew, onPick }: AddMenuProps) {
  return (
    <DropdownMenu>
      <Tooltip>
        <DropdownMenuTrigger
          render={
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Add"
                  className={cn(
                    "[&_svg:not([class*='size-'])]:size-4",
                    hidden && "invisible"
                  )}
                />
              }
            />
          }
        >
          <Plus aria-hidden="true" />
        </DropdownMenuTrigger>
        <TooltipContent side="bottom">Add</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        <DropdownMenuItem onClick={onNew}>
          <SquarePen aria-hidden="true" />
          New text
          <span className="ml-auto pl-4 pointer-coarse:hidden">
            <Keys shortcut={shortcuts.newText} />
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onPick}>
          <FileUp aria-hidden="true" />
          Open files
          <span className="ml-auto pl-4 pointer-coarse:hidden">
            <Keys shortcut={shortcuts.openFile} />
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
