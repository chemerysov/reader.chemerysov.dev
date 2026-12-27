import { speeds } from "@/speech/speed"

const isApple = /Mac|iPhone|iPad/.test(navigator.userAgent)

/** The key shortcuts combine with: Command on Apple devices, Control elsewhere. */
export const modifier = isApple
  ? { label: "⌘", aria: "Meta" }
  : { label: "Ctrl", aria: "Control" }

export function hasModifier(event: KeyboardEvent): boolean {
  return isApple ? event.metaKey : event.ctrlKey
}

// The keys that act alone, by where they are on the keyboard, so that they
// work in a layout that types other letters there, such as a Cyrillic one.
const PLACES: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Minus: "-",
  Equal: "=",
  Slash: "/",
}

/**
 * The key pressed as the shortcuts name it: what it types when that is a
 * Latin letter or one of the signs used, else what its place on the keyboard
 * types in the layout the shortcuts were written for.
 */
export function keyOf(event: KeyboardEvent): string {
  if (/^[a-z,.<>\-=+/?]$/i.test(event.key)) {
    return event.key.toLowerCase()
  }
  const letter = /^Key([A-Z])$/.exec(event.code)?.[1]
  return letter?.toLowerCase() ?? PLACES[event.code] ?? event.key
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
  /** The browser's own. */
  copy: { keys: [modifier.label, "C"], aria: `${modifier.aria}+C` },
  follow: { keys: ["F"], aria: "F" },
  /** To where a link of a PDF was pressed. */
  back: { keys: ["B"], aria: "B" },
  edit: { keys: ["E"], aria: "E" },
  done: { keys: ["Esc"], aria: "Escape" },
  newText: { keys: ["N"], aria: "N" },
  library: { keys: ["L"], aria: "L" },
  openFile: { keys: ["O"], aria: "O" },
  // In the library.
  newFolder: { keys: ["⇧", "N"], aria: "Shift+N" },
  select: { keys: ["X"], aria: "X" },
  selectAll: { keys: [modifier.label, "A"], aria: `${modifier.aria}+A` },
  move: { keys: ["M"], aria: "M" },
  remove: { keys: [isApple ? "⌫" : "Del"], aria: "Delete Backspace" },
  pages: { keys: ["G"], aria: "G" },
  voices: { keys: ["V"], aria: "V" },
  settings: { keys: ["S"], aria: "S" },
  speed: { keys: [",", "."], aria: ", ." },
  smaller: { keys: ["-"], aria: "-" },
  larger: { keys: ["="], aria: "=" },
  help: { keys: ["?"], aria: "Shift+/" },
} satisfies Record<string, Shortcut>

// Inputs that are pressed, set or picked, not typed in.
const NOT_TYPED = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
])

/** Whether a key pressed there types. */
export function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && !NOT_TYPED.has(target.type)) ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

/** Whether what is there is in a dialog, menu or list, whose keys are its own. */
export function inPopup(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('[role="dialog"], [role="menu"], [role="listbox"]') !== null
  )
}

const SLIDER = "input[type='range'], [role='slider']"
const CONTROL = `button, a, input, select, summary, audio, video, [role='button'], [role='checkbox'], [role='combobox'], [role='switch'], ${SLIDER}`

const isWithin = (target: EventTarget | null, selector: string) =>
  target instanceof Element && target.closest(selector) !== null

/** Whether what has the focus is pressed by Space or Enter. */
export const isControl = (target: EventTarget | null): boolean =>
  isWithin(target, CONTROL)

// Whether the focus was last moved with the Tab key. What was pressed with the
// mouse keeps the focus too, and there the keys are meant for the reading.
let tabbed = false
if (typeof window !== "undefined") {
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Tab") {
        tabbed = true
      }
    },
    true
  )
  window.addEventListener(
    "pointerdown",
    () => {
      tabbed = false
    },
    true
  )
}

/** Whether what has the focus was reached with the Tab key. */
export const isTabbed = () => tabbed

type Reading = {
  /** A reading plays or is paused. */
  reading: boolean
  speed: number
  /** Reads, pauses or resumes; null where Space is left to the page. */
  onToggle: (() => void) | null
  onStep: (direction: 1 | -1) => void
  onFollow: () => void
  onSpeed: (speed: number) => void
}

/**
 * Does what a key does to a reading, in the app and on the landing page
 * alike. Returns whether it was such a key.
 */
export function pressReadingKey(
  event: KeyboardEvent,
  { reading, speed, onToggle, onStep, onFollow, onSpeed }: Reading
): boolean {
  const act = (action: () => void) => {
    event.preventDefault()
    action()
    return true
  }
  // Where the key was pressed, also inside the extension's own frame.
  const [target = null] = event.composedPath()
  switch (event.key) {
    case " ":
      return onToggle !== null && !(tabbed && isControl(target))
        ? act(onToggle)
        : false
    case "ArrowLeft":
    case "ArrowRight":
      return reading && !(tabbed && isWithin(target, SLIDER))
        ? act(() => onStep(event.key === "ArrowLeft" ? -1 : 1))
        : false
  }
  switch (keyOf(event)) {
    // The keys that type < and > with Shift, pressed with it or without.
    case ",":
    case "<":
      return act(() => onSpeed(speeds.next(speed, -1)))
    case ".":
    case ">":
      return act(() => onSpeed(speeds.next(speed, 1)))
    case "f":
      return reading ? act(onFollow) : false
  }
  return false
}
