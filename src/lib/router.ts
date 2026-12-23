// The app's views, each with an address of its own under /app/: the library
// at /app/ itself, every kept text at /app/text/ and its number, a text not
// kept yet at /app/new, and the settings.

import { useMemo, useSyncExternalStore } from "react"

export type Route =
  | { view: "library" }
  /** A kept text, or with no `id` one that is not kept yet. */
  | { view: "text"; id: number | null }
  | { view: "settings" }

const LIBRARY = "/app/"
const NEW = "/app/new"
const TEXT = "/app/text/"
const SETTINGS = "/app/settings"

export function hrefOf(route: Route): string {
  if (route.view === "text") {
    return route.id === null ? NEW : `${TEXT}${route.id}`
  }
  return route.view === "settings" ? SETTINGS : LIBRARY
}

/** The view an address shows; one that names nothing shows the library. */
export function routeOf(pathname: string): Route {
  const path = pathname.replace(/\/$/, "")
  if (path === SETTINGS) {
    return { view: "settings" }
  }
  if (path === NEW) {
    return { view: "text", id: null }
  }
  const id = /^\/app\/text\/([1-9]\d*)$/.exec(path)?.[1]
  return id === undefined
    ? { view: "library" }
    : { view: "text", id: Number(id) }
}

const listeners = new Set<() => void>()

function changed() {
  for (const listener of listeners) {
    listener()
  }
}

addEventListener("popstate", changed)

// An address that names nothing, such as the library's old one, becomes the
// address of what it shows.
if (hrefOf(routeOf(location.pathname)) !== location.pathname) {
  history.replaceState(null, "", hrefOf(routeOf(location.pathname)))
}

/**
 * Goes to a view. `replace` puts it in place of the address shown, as when a
 * new text is kept and gets its number.
 */
export function navigate(route: Route, replace = false) {
  const href = hrefOf(route)
  if (href !== location.pathname) {
    if (replace) {
      history.replaceState(null, "", href)
    } else {
      history.pushState(null, "", href)
    }
    changed()
  }
}

export function useRoute(): Route {
  const pathname = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => location.pathname
  )
  return useMemo(() => routeOf(pathname), [pathname])
}
