const isApple = /Mac|iPhone|iPad/.test(navigator.userAgent)

/** The key shortcuts combine with: Command on Apple devices, Control elsewhere. */
export const modifier = isApple
  ? { label: "⌘", aria: "Meta" }
  : { label: "Ctrl", aria: "Control" }

export function hasModifier(event: KeyboardEvent): boolean {
  return isApple ? event.metaKey : event.ctrlKey
}

/** A shortcut as shown, key by key, and as `aria-keyshortcuts` names it. */
export type Shortcut = { keys: string[]; aria: string }

export const shortcuts = {
  toggle: { keys: ["Space"], aria: "Space" },
  /** The same from inside the text field, where Space types a space. */
  toggleInField: {
    keys: [modifier.label, "↵"],
    aria: `${modifier.aria}+Enter`,
  },
  stop: { keys: ["Esc"], aria: "Escape" },
  previous: { keys: ["←"], aria: "ArrowLeft" },
  next: { keys: ["→"], aria: "ArrowRight" },
  readSelection: { keys: ["↵"], aria: "Enter" },
  follow: { keys: ["F"], aria: "F" },
  edit: { keys: ["E"], aria: "E" },
  done: { keys: ["Esc"], aria: "Escape" },
  newText: { keys: ["N"], aria: "N" },
  library: { keys: ["L"], aria: "L" },
  voices: { keys: ["V"], aria: "V" },
  settings: { keys: ["S"], aria: "S" },
  speed: { keys: ["<", ">"], aria: "Shift+, Shift+." },
  smaller: { keys: ["-"], aria: "-" },
  larger: { keys: ["="], aria: "=" },
  help: { keys: ["?"], aria: "Shift+/" },
} satisfies Record<string, Shortcut>
