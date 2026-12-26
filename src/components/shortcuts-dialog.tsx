import { Keys } from "@/components/keys"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { type Shortcut, shortcuts } from "@/lib/keyboard"

const both = (a: Shortcut, b: Shortcut): Shortcut => ({
  keys: [...a.keys, ...b.keys],
  aria: `${a.aria} ${b.aria}`,
})

const KEYS: [string, Shortcut][] = [
  ["Read aloud, pause or resume", shortcuts.toggle],
  ["The same, while typing", shortcuts.toggleInField],
  ["Stop", shortcuts.stop],
  ["Previous or next sentence", both(shortcuts.previous, shortcuts.next)],
  ["Read the selection", shortcuts.readSelection],
  ["Follow the reading", shortcuts.follow],
  ["Back from a link in a PDF", shortcuts.back],
  ["Slower or faster", shortcuts.speed],
  ["Smaller or larger", both(shortcuts.smaller, shortcuts.larger)],
  ["Edit the text", shortcuts.edit],
  ["Done editing", shortcuts.done],
  ["Pages of a PDF, contents of a book", shortcuts.pages],
  ["New text", shortcuts.newText],
  ["Library", shortcuts.library],
  ["Open files", shortcuts.openFile],
  ["New folder, in the library", shortcuts.newFolder],
  ["Select, in the library", shortcuts.select],
  ["Select all", shortcuts.selectAll],
  ["Move the selected", shortcuts.move],
  ["Remove the selected", shortcuts.remove],
  ["Voices", shortcuts.voices],
  ["Settings", shortcuts.settings],
  ["Keyboard", shortcuts.help],
]

/** The list of shortcuts, as the dialog and the settings show it. */
export function ShortcutList() {
  return (
    <dl className="flex flex-col gap-2">
      {KEYS.map(([label, shortcut]) => (
        <div key={label} className="flex items-center justify-between gap-4">
          <dt>{label}</dt>
          <dd className="flex gap-1">
            <Keys shortcut={shortcut} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] gap-4 overflow-y-auto sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">Keyboard</DialogTitle>
        </DialogHeader>
        <ShortcutList />
      </DialogContent>
    </Dialog>
  )
}
