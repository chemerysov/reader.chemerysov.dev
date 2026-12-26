// The extension's settings: the app's own voices and the settings that a
// web page's reading can use, kept in the extension and nowhere else.

import { useState, useSyncExternalStore } from "react"

import { Keys } from "@/components/keys"
import {
  Confirm,
  Link,
  ModelRows,
  ReadingToggles,
  ReadsSection,
  Row,
  Section,
  SpeedRow,
  ThemeRow,
  VoiceSection,
} from "@/components/settings-parts"
import { VoicePicker } from "@/components/voice-picker"
import { type Shortcut, shortcuts } from "@/lib/keyboard"
import { settings } from "@/lib/settings"
import type { Language } from "@/speech/languages"
import { useKeptModels } from "@/speech/use-kept-models"

import type { RemotePlayer } from "./remote-player"

const SITE = "https://reader.chemerysov.dev"

const both = (a: Shortcut, b: Shortcut): Shortcut => ({
  keys: [...a.keys, ...b.keys],
  aria: `${a.aria} ${b.aria}`,
})

// The keys that work on a page while it is read.
const KEYS: [string, Shortcut][] = [
  ["Pause or resume", shortcuts.toggle],
  ["Stop", shortcuts.stop],
  ["Previous or next sentence", both(shortcuts.previous, shortcuts.next)],
  ["Read the selection", shortcuts.readSelection],
  ["Follow the reading", shortcuts.follow],
  ["Slower or faster", shortcuts.speed],
]

export function OptionsPage({ player }: { player: RemotePlayer }) {
  const state = useSyncExternalStore(player.subscribe, player.getSnapshot)
  const [voices, setVoices] = useState<{ language: Language | null } | null>(
    null
  )
  const { kept, forget } = useKeptModels(player, state)

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-9 px-6 pt-8 pb-24 text-sm sm:pt-12">
      <h1 className="text-2xl font-semibold tracking-tight">Reader</h1>

      <VoiceSection
        state={state}
        onVoices={(language) => setVoices({ language })}
      />

      <Section title="Reading">
        <SpeedRow player={player} state={state} />
        <ThemeRow />
        <ReadingToggles />
      </Section>

      <ReadsSection page />

      <Section title="Storage">
        <ModelRows kept={kept} onForget={(model) => void forget(model)} />
        <Row label="Everything" info="The voices and these settings.">
          <Confirm
            label="Remove everything"
            onConfirm={() => {
              void forget()
              settings.reset()
            }}
          />
        </Row>
        <Row label="Settings">
          <Confirm label="Reset" onConfirm={() => settings.reset()} />
        </Row>
      </Section>

      <Section title="Keyboard">
        <dl className="flex flex-col gap-2 py-3">
          {KEYS.map(([label, shortcut]) => (
            <div
              key={label}
              className="flex items-center justify-between gap-4"
            >
              <dt>{label}</dt>
              <dd className="flex gap-1">
                <Keys shortcut={shortcut} />
              </dd>
            </div>
          ))}
        </dl>
      </Section>

      <nav className="flex flex-wrap gap-x-5 gap-y-2 text-muted-foreground">
        <Link href={`${SITE}/`}>About Reader</Link>
        <Link href={`${SITE}/voices/`}>Voices compared</Link>
        <Link href={`${SITE}/legal/`}>Privacy and terms</Link>
        <Link href={import.meta.env.VITE_SOURCE_URL}>Source code</Link>
        <Link href="/licenses.txt">Licences</Link>
      </nav>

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
