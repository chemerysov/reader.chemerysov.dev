// What a page keeps folded away until the pointer or a press opens it, such
// as a note under a word or a closed section: which parts of the page those
// are, and opening them while they are read.

import type { Span } from "@/lib/segments"

/** A part of the page that is folded, and where it is in what is read. */
export type Fold = Span & { element: HTMLElement }

// What opens over a page rather than belonging to its text.
const APART =
  "nav, menu, dialog, form, [role='menu'], [role='menubar'], [role='listbox'], [role='dialog'], [role='alertdialog'], [role='navigation'], [role='search']"
const CONTROLS = "input, select, textarea, nav, [role='menuitem']"

// Where a page writes what opens an element, by the element's `id`.
const OPENERS =
  "[aria-controls], [aria-describedby], [aria-details], [popovertarget], [data-target], [data-bs-target], a[href^='#']"

// The states a page's styles open a note in. A class name that holds one,
// as `hover\\:block`, is another thing.
const POINTED = /(?<!\\):(?:hover|focus-within|focus-visible|focus|active)\b/g

const opens = (style: CSSStyleDeclaration) =>
  (style.display !== "" && style.display !== "none") ||
  style.visibility === "visible" ||
  (style.opacity !== "" && Number(style.opacity) > 0)

/** The selectors of what the page's styles open under the pointer. */
function opened(): string[] {
  const found = new Set<string>()
  const visit = (rules: CSSRuleList, around: string) => {
    for (const rule of rules) {
      let selector = around
      if (rule instanceof CSSStyleRule) {
        selector =
          around === ""
            ? rule.selectorText
            : rule.selectorText.replaceAll("&", `:is(${around})`)
      }
      const style =
        "style" in rule && rule.style instanceof CSSStyleDeclaration
          ? rule.style
          : null
      if (style !== null && selector.search(POINTED) !== -1 && opens(style)) {
        found.add(selector.replace(POINTED, ""))
      }
      if ("cssRules" in rule && rule.cssRules instanceof CSSRuleList) {
        visit(rule.cssRules, selector)
      }
    }
  }
  for (const sheet of [
    ...document.styleSheets,
    ...document.adoptedStyleSheets,
  ]) {
    try {
      visit(sheet.cssRules, "")
    } catch {
      // Another site's stylesheet, which the browser keeps to itself.
    }
  }
  return [...found]
}

/** Tells what is folded away on the page as it is now. */
export class Folds {
  #opened: string[] | null = null
  #named: Set<string> | null = null

  /** The element is opened by the pointer over it or beside it. */
  underPointer(element: HTMLElement): boolean {
    this.#opened ??= opened()
    return this.#opened.some((selector) => {
      try {
        return element.matches(selector)
      } catch {
        // A selector that makes no sense without its state.
        return false
      }
    })
  }

  #isNamed(element: HTMLElement): boolean {
    if (this.#named === null) {
      this.#named = new Set()
      for (const opener of document.querySelectorAll(OPENERS)) {
        for (const name of [
          "aria-controls",
          "aria-describedby",
          "aria-details",
          "popovertarget",
          "data-target",
          "data-bs-target",
          "href",
        ]) {
          for (const id of (opener.getAttribute(name) ?? "").split(/\s+/)) {
            this.#named.add(id.replace(/^#/, ""))
          }
        }
      }
    }
    return element.id !== "" && this.#named.has(element.id)
  }

  /**
   * An element out of sight is a note or a section that the page opens, not
   * a menu or something the page has no use for now.
   */
  has(element: HTMLElement): boolean {
    if (
      element.closest(APART) !== null ||
      element.querySelector(CONTROLS) !== null
    ) {
      return false
    }
    const role = element.getAttribute("role") ?? ""
    const before = element.previousElementSibling
    return (
      /^(?:note|tooltip|tabpanel|doc-footnote)$/.test(role) ||
      element.getAttribute("hidden") === "until-found" ||
      before?.getAttribute("aria-expanded") === "false" ||
      before?.querySelector("[aria-expanded='false']") != null ||
      this.#isNamed(element) ||
      this.underPointer(element)
    )
  }
}

// What a folded element is given to be seen.
const OPEN = [
  ["visibility", "visible"],
  ["opacity", "1"],
  ["content-visibility", "visible"],
  // No waiting, as for a pointer that only passes over.
  ["transition", "none"],
] as const

/** Opens an element; what is returned leaves it as it was. */
function unfold(element: HTMLElement): () => void {
  if (element instanceof HTMLDetailsElement) {
    if (element.open) {
      return () => undefined
    }
    element.open = true
    return () => {
      element.open = false
    }
  }
  const { style } = element
  const written = element.hasAttribute("style")
  const were: [name: string, value: string, priority: string][] = []
  const set = (name: string, value: string) => {
    were.push([
      name,
      style.getPropertyValue(name),
      style.getPropertyPriority(name),
    ])
    style.setProperty(name, value, "important")
  }
  if (getComputedStyle(element).display === "none") {
    set("display", "block")
  }
  for (const [name, value] of OPEN) {
    set(name, value)
  }
  return () => {
    for (const [name, value, priority] of were) {
      style.setProperty(name, value, priority)
    }
    // Chrome writes the attribute only once it is asked for, and leaves an
    // empty one after a removal that came before.
    if (!written && element.getAttribute("style") === "") {
      element.removeAttribute("style")
    }
  }
}

/** Opens what is folded on the page while it is read, and closes it after. */
export class Unfolding {
  #folds: Fold[]
  #open = new Map<Fold, () => void>()

  constructor(folds: Fold[]) {
    this.#folds = folds
  }

  /** What is read now is the text from `start` to `end`. */
  show(start: number, end: number) {
    const now = this.#folds.filter(
      (fold) => fold.start < end && fold.end > start
    )
    for (const [fold, close] of [...this.#open].toReversed()) {
      if (!now.includes(fold)) {
        close()
        this.#open.delete(fold)
      }
    }
    for (const fold of now) {
      if (!this.#open.has(fold)) {
        this.#open.set(fold, unfold(fold.element))
      }
    }
  }

  close() {
    this.show(-1, -1)
  }
}
