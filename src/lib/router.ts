// The app's views, each with an address of its own under /app/: the library
// at /app/ itself, a folder of it at /app/folder/ and its number, every kept
// text at /app/text/ and its number, a text not kept yet at /app/new, and the
// settings.

import { useMemo, useSyncExternalStore } from "react"

export type Route =
  /** The library, open on a folder or, with none, at its top. */
  | { view: "library"; folder: number | null }
  /** A kept text, or with no `id` one that is not kept yet. */
  | { view: "text"; id: number | null }
  | { view: "settings" }

const LIBRARY = "/app/"
const FOLDER = "/app/folder/"
const NEW = "/app/new"
const TEXT = "/app/text/"
const SETTINGS = "/app/settings"

export function hrefOf(route: Route): string {
  if (route.view === "text") {
    return route.id === null ? NEW : `${TEXT}${route.id}`
  }
  if (route.view === "settings") {
    return SETTINGS
  }
  return route.folder === null ? LIBRARY : `${FOLDER}${route.folder}`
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
  const [, kind, id] = /^\/app\/(text|folder)\/([1-9]\d*)$/.exec(path) ?? []
  return kind === "text"
    ? { view: "text", id: Number(id) }
    : { view: "library", folder: kind === "folder" ? Number(id) : null }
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

/**
 * Whether a click on a link is for this tab. With Command, Control, Shift or
 * Option the browser opens a tab or a window, or saves it, by itself.
 */
export const isForHere = (event: {
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}): boolean =>
  !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
