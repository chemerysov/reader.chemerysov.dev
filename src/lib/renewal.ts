// Whether the site has another version than the one that runs here. A tab may
// stay open for days, and goes on with the version it was opened with: files
// opened in it would be read as that version read them.

// The app's script, whose name changes with every version, or null where it
// is not built.
const own =
  [...document.querySelectorAll<HTMLScriptElement>("script[src]")]
    .map((script) => new URL(script.src).pathname)
    .find((path) => /^\/assets\/index-[^/]+\.js$/.test(path)) ?? null

// How often the site is asked at most, in milliseconds.
const REST = 60_000
// Kept for the tab, so that it does not load again and again when the page it
// is given stays the same.
const RENEWED = "reader-renewed"

let looked = Date.now()
let other = false

/** Asks the site for the app's page and looks which script it names. */
export async function hasOther(): Promise<boolean> {
  if (own === null || other || Date.now() - looked < REST) {
    return other
  }
  looked = Date.now()
  try {
    const response = await fetch("/app/", { cache: "no-cache" })
    const [script] =
      /\/assets\/index-[^/"]+\.js/.exec(
        response.ok ? await response.text() : ""
      ) ?? []
    other = script !== undefined && script !== own
  } catch {
    // Without a network this version is the one there is.
  }
  return other
}

/** Loads the app again, unless that was tried from this very version. */
export function renew() {
  try {
    if (own === null || sessionStorage.getItem(RENEWED) === own) {
      return
    }
    sessionStorage.setItem(RENEWED, own)
  } catch {
    // Nothing to tell a second try by, so there is no first.
    return
  }
  location.reload()
}
