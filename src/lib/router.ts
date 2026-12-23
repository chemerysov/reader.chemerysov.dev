// The app's views, each with an address of its own under /app/.

import { useSyncExternalStore } from "react"

export type Route = "reader" | "library" | "settings"

const PATHS: Record<Route, string> = {
  reader: "/app/",
  library: "/app/library",
  settings: "/app/settings",
}

function current(): Route {
  const path = location.pathname.replace(/\/$/, "")
  return path === PATHS.settings
    ? "settings"
    : path === PATHS.library
      ? "library"
      : "reader"
}

const listeners = new Set<() => void>()

addEventListener("popstate", () => {
  for (const listener of listeners) {
    listener()
  }
})

export const hrefOf = (route: Route) => PATHS[route]

export function navigate(route: Route) {
  if (route !== current()) {
    history.pushState(null, "", PATHS[route])
    for (const listener of listeners) {
      listener()
    }
  }
}

export function useRoute(): Route {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, current)
}
