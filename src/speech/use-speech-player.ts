import { useSyncExternalStore } from "react"

import { type Settings, settings } from "@/lib/settings"

import type { Preferences } from "./messages"
import { startWorker } from "./speaker"
import { SpeechPlayer } from "./speech-player"

const preferencesOf = ({ voice, voices, language }: Settings): Preferences => ({
  voice,
  byLanguage: voices,
  language,
})

let player: SpeechPlayer | null = null

// One player for the whole app, created on first use so that its worker looks
// for the voice in this browser as soon as the page renders. It follows the
// settings from then on.
function getPlayer(): SpeechPlayer {
  if (player === null) {
    let known = settings.get()
    const created = new SpeechPlayer(
      preferencesOf(known),
      known.device,
      startWorker
    )
    settings.subscribe(() => {
      const next = settings.get()
      if (next.device !== known.device) {
        created.setDevice(next.device)
      }
      if (
        next.voice !== known.voice ||
        next.voices !== known.voices ||
        next.language !== known.language
      ) {
        created.setPreferences(preferencesOf(next))
      }
      known = next
    })
    player = created
  }
  return player
}

export function useSpeechPlayer() {
  const speechPlayer = getPlayer()
  const state = useSyncExternalStore(
    speechPlayer.subscribe,
    speechPlayer.getSnapshot
  )
  return { state, player: speechPlayer }
}
