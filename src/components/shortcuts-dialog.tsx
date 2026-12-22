import { Keys } from "@/components/keys"
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
  ["The same, while typing in the text", shortcuts.toggleInField],
  ["Stop", shortcuts.stop],
  ["Previous or next sentence", both(shortcuts.previous, shortcuts.next)],
  ["Read the selection", shortcuts.readSelection],
  ["Follow the reading", shortcuts.follow],
  ["Slower or faster", shortcuts.speed],
  ["Smaller or larger text", both(shortcuts.smaller, shortcuts.larger)],
  ["Edit the text", shortcuts.edit],
  ["Done editing", shortcuts.done],
  ["New text", shortcuts.newText],
  ["Library", shortcuts.library],
  ["Voices", shortcuts.voices],
  ["Settings", shortcuts.settings],
  ["These shortcuts", shortcuts.help],
]

/** The list of shortcuts, as the dialog and the settings show it. */
export function ShortcutList() {
  return (
    <dl className="flex flex-col gap-1.5">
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
          <DialogTitle>Keyboard</DialogTitle>
          <DialogDescription>
            Single keys work outside the text field.
          </DialogDescription>
        </DialogHeader>
        <ShortcutList />
      </DialogContent>
    </Dialog>
  )
}
