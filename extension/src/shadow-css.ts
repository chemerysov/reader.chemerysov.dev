// Reader's stylesheet made fit for a frame of its own on another's page (a
// shadow root), where three things it relies on do not hold.

// Reader's root font size, which its rem are measured in (`src/index.css`).
const REM = 18

/**
 * The stylesheet for a shadow root: its lengths in pixels, since rem there
 * is the page's own; its root rules on the host; and the starting values
 * that `@property` gives, which a shadow root ignores, set on everything, or
 * on the host alone for a property that is inherited.
 */
export function forShadow(css: string): string {
  const starts: string[] = []
  const inherited: string[] = []
  for (const [, name = "", body = ""] of css.matchAll(
    /@property\s+(--[\w-]+)\s*\{([^}]*)\}/g
  )) {
    const value = /initial-value\s*:\s*([^;]+)/.exec(body)?.[1]?.trim()
    if (value === undefined) {
      continue
    }
    // A registered length may be written 0; in a sum it needs its unit.
    const length = /syntax\s*:\s*"[^"]*<length/.test(body) && value === "0"
    const start = `${name}:${length ? "0px" : value}`
    if (/inherits\s*:\s*true/.test(body)) {
      inherited.push(start)
    } else {
      starts.push(start)
    }
  }
  const fitted = css
    .replace(
      // Not in the name of a class, "h-[min(32rem,50vh)]", where a backslash
      // comes after it.
      /(-?(?:\d+\.?\d*|\.\d+))rem\b(?!\\)/g,
      (_, length: string) => `${Number((Number(length) * REM).toFixed(4))}px`
    )
    .replace(/:root(\[[^\]]*\])/g, ":host($1)")
    .replace(/:root\b/g, ":host")
  const rules = [
    ...(inherited.length > 0 ? [`:host{${inherited.join(";")}}`] : []),
    ...(starts.length > 0
      ? [`*,::before,::after,::backdrop{${starts.join(";")}}`]
      : []),
  ]
  // In a layer declared before all others, so that every rule overrides it.
  return rules.length === 0
    ? fitted
    : `@layer reader-starts{${rules.join("")}}${fitted}`
}
