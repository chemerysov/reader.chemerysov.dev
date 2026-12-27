// The settings as the script in a page has them, in place of
// `src/lib/settings.ts` (`../vite.config.ts` puts one for the other): storage
// there is the page's own, and theirs is with the player.

import { useSyncExternalStore } from "react"

import { DEFAULTS, type Settings } from "@/lib/settings-defaults"

import type { RemotePlayer } from "./remote-player"

export type {
  PageLayout,
  Settings,
  Theme,
  Typeface,
} from "@/lib/settings-defaults"

let keeper: RemotePlayer | null = null

/** Has the settings from the player given, from then on. */
export function settingsFrom(player: RemotePlayer) {
  keeper = player
}

export const settings = {
  get: () => keeper?.settings() ?? DEFAULTS,
  set: (changes: Partial<Settings>) => keeper?.change(changes),
  reset: () => keeper?.reset(),
  subscribe: (listener: () => void) =>
    keeper?.subscribe(listener) ?? (() => undefined),
}

export function useSettings(): Settings {
  return useSyncExternalStore(settings.subscribe, settings.get)
}
