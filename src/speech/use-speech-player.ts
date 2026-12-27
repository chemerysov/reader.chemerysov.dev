import { useSyncExternalStore } from "react"

import { type Settings, settings } from "@/lib/settings"

import type { Preferences } from "./messages"
import { startWorker } from "./speaker"
import { SpeechPlayer } from "./speech-player"

const preferencesOf = ({
  voice,
  voices,
  language,
  readMarks,
  readParentheses,
  readBrackets,
}: Settings): Preferences => ({
  voice,
  byLanguage: voices,
  language,
  skips: {
    marks: !readMarks,
    parentheses: !readParentheses,
    brackets: !readBrackets,
  },
})

let player: SpeechPlayer | null = null

// One player for the whole app, created on first use so that its worker looks
// for the voice in this browser as soon as the page renders. It follows the
// settings from then on.
export function sharedPlayer(): SpeechPlayer {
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
        next.language !== known.language ||
        next.readMarks !== known.readMarks ||
        next.readParentheses !== known.readParentheses ||
        next.readBrackets !== known.readBrackets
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
  const speechPlayer = sharedPlayer()
  const state = useSyncExternalStore(
    speechPlayer.subscribe,
    speechPlayer.getSnapshot
  )
  return { state, player: speechPlayer }
}
