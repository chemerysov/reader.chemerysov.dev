// The app's two views, each with an address of its own under /app/.

import { useSyncExternalStore } from "react"

export type Route = "reader" | "settings"

const PATHS: Record<Route, string> = {
  reader: "/app/",
  settings: "/app/settings",
}

function current(): Route {
  return location.pathname.replace(/\/$/, "") === PATHS.settings
    ? "settings"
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
