// The extension's settings: the app's own voices and the settings that a web
// page's reading can use. They open out of the bar on the page being read,
// and make up the page Chrome links to as the extension's options.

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
import { type Shortcut, shortcuts } from "@/lib/keyboard"
import { settings } from "@/lib/settings"
import type { Language } from "@/speech/languages"
import type { PlayerState } from "@/speech/speech-player"
import { useKeptModels } from "@/speech/use-kept-models"

import type { ToBackground } from "./protocol"
import type { RemotePlayer } from "./remote-player"

const SITE = "https://reader.chemerysov.dev"
const LICENCES: ToBackground = { type: "licences" }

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
  ["Settings", shortcuts.settings],
]

export function SettingsSections({
  player,
  state,
  speed,
  onVoices,
}: {
  player: RemotePlayer
  state: PlayerState
  /** Also the speed, where no bar is in sight that has it. */
  speed: boolean
  onVoices: (language: Language | null) => void
}) {
  const { kept, forget } = useKeptModels(player, state)
  return (
    <>
      <VoiceSection state={state} onVoices={onVoices} />

      <Section title="Reading">
        {speed && <SpeedRow player={player} state={state} />}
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
        <button
          type="button"
          className="hover:text-foreground"
          onClick={() => void chrome.runtime.sendMessage(LICENCES)}
        >
          Licences
        </button>
      </nav>
    </>
  )
}
