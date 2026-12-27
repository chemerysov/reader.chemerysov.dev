// The extension's settings as a page of their own, which Chrome links to.

import { useState, useSyncExternalStore } from "react"

import { VoicePicker } from "@/components/voice-picker"
import type { Language } from "@/speech/languages"

import type { RemotePlayer } from "./remote-player"
import { SettingsSections } from "./settings-sections"

export function OptionsPage({ player }: { player: RemotePlayer }) {
  const state = useSyncExternalStore(player.subscribe, player.getSnapshot)
  const [voices, setVoices] = useState<{ language: Language | null } | null>(
    null
  )
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-9 px-6 pt-8 pb-24 text-sm sm:pt-12">
      <h1 className="text-2xl font-semibold tracking-tight">Reader</h1>
      <SettingsSections
        player={player}
        state={state}
        speed
        onVoices={(language) => setVoices({ language })}
      />
      <VoicePicker
        open={voices !== null}
        onOpenChange={(open) => {
          if (!open) {
            player.stop()
            setVoices(null)
          }
        }}
        player={player}
        state={state}
        language={voices?.language ?? null}
        excerpt=""
      />
    </div>
  )
}
