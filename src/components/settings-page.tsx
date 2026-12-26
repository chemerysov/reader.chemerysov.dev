import { useEffect, useState } from "react"

import { Segments } from "@/components/appearance-menu"
import {
  Choice,
  Confirm,
  Link,
  ModelRows,
  ReadingToggles,
  Row,
  Section,
  SpeedRow,
  ThemeRow,
  Toggle,
  VoiceSection,
} from "@/components/settings-parts"
import { ShortcutList } from "@/components/shortcuts-dialog"
import { Button } from "@/components/ui/button"
import { exportTexts, removeAllTexts, useEntries } from "@/lib/library"
import { megabytes } from "@/lib/megabytes"
import { keptPageModels } from "@/pdf/models"
import { forgetVision, useVision } from "@/pdf/vision"
import { type Settings, settings, useSettings } from "@/lib/settings"
import { textSizes } from "@/lib/text-size"
import type { Language } from "@/speech/languages"
import type { PlayerState, SpeechPlayer } from "@/speech/speech-player"
import { useKeptModels } from "@/speech/use-kept-models"

type SettingsPageProps = {
  player: SpeechPlayer
  state: PlayerState
  textSize: number
  onTextSize: (size: number) => void
  /** Opens the voices, for the usual voice or for a language. */
  onVoices: (language: Language | null) => void
}

/** Saves every kept text as one file. */
async function download() {
  const file = new Blob([await exportTexts()], { type: "application/json" })
  const link = document.createElement("a")
  link.href = URL.createObjectURL(file)
  link.download = "reader-library.json"
  link.click()
  URL.revokeObjectURL(link.href)
}

const set = (changes: Partial<Settings>) => settings.set(changes)

/**
 * What the reader can set. Everything here is kept in this browser and
 * nowhere else, so each device has settings of its own.
 */
export function SettingsPage({
  player,
  state,
  textSize,
  onTextSize,
  onVoices,
}: SettingsPageProps) {
  const chosen = useSettings()
  const entries = useEntries()

  // What this browser keeps, counted again after each removal.
  const { kept, forget } = useKeptModels(player, state)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted)
  }, [])

  // The models that read the pages of PDFs, counted like the voices.
  const seeing = useVision()
  const [pageModels, setPageModels] = useState(0)
  useEffect(() => {
    if (seeing.status !== "loading") {
      void keptPageModels().then(setPageModels)
    }
  }, [seeing.status])

  async function forgetPages() {
    await forgetVision()
    setPageModels(await keptPageModels())
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-9 px-6 pt-8 pb-24 text-sm sm:pt-12">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

        <VoiceSection state={state} onVoices={onVoices} />

        <Section title="Reading">
          <SpeedRow player={player} state={state} />
          <Row label="Text size">
            <Choice
              label="Text size"
              value={textSize}
              options={textSizes.values}
              name={(size) => `${size} px`}
              onChange={onTextSize}
            />
          </Row>
          <Row label="Typeface">
            <div className="w-44">
              <Segments
                label="Typeface"
                value={chosen.typeface}
                options={
                  [
                    ["sans", "Sans"],
                    ["serif", "Serif"],
                  ] as const
                }
                onChange={(typeface) => set({ typeface })}
              />
            </div>
          </Row>
          <ThemeRow />
          <ReadingToggles />
        </Section>

        <Section title="PDFs">
          <Row
            label="Page layout"
            info="The layout model tells columns, tables, figures and footnotes apart, and is a download of 137 MB. Geometry goes by the white space between columns alone, and is what a phone uses unless told otherwise."
          >
            <Choice
              label="Page layout"
              value={chosen.pageLayout}
              options={["auto", "model", "geometry"] as const}
              name={(value) =>
                ({
                  auto: "Whichever is best",
                  model: "Layout model",
                  geometry: "Geometry",
                })[value]
              }
              onChange={(pageLayout) => set({ pageLayout })}
            />
          </Row>
          <Toggle
            label="Read captions"
            checked={chosen.readCaptions}
            onChange={(readCaptions) => set({ readCaptions })}
          />
          <Toggle
            label="Read footnotes"
            checked={chosen.readFootnotes}
            onChange={(readFootnotes) => set({ readFootnotes })}
          />
          <Toggle
            label="Read tables"
            checked={chosen.readTables}
            onChange={(readTables) => set({ readTables })}
          />
          <Toggle
            label="Read references"
            checked={chosen.readReferences}
            onChange={(readReferences) => set({ readReferences })}
          />
        </Section>

        <Section title="Storage">
          <Toggle
            label="Keep texts"
            info="In this browser and nowhere else, with how far each was read."
            checked={chosen.keepTexts}
            onChange={(keepTexts) => set({ keepTexts })}
          />
          <Toggle
            label="Ask before removing"
            info="A text, a folder with what is in it, or a voice. Removing all of them at once is always asked about."
            checked={chosen.askRemove}
            onChange={(askRemove) => set({ askRemove })}
          />
          <Row
            label={
              entries === null
                ? "Texts"
                : `${entries.length} ${entries.length === 1 ? "text" : "texts"}`
            }
          >
            <Button
              variant="outline"
              size="lg"
              disabled={(entries?.length ?? 0) === 0}
              onClick={() => void download()}
            >
              Save a copy
            </Button>
            <Confirm
              label="Remove all"
              disabled={(entries?.length ?? 0) === 0}
              onConfirm={() => void removeAllTexts()}
            />
          </Row>
          <ModelRows kept={kept} onForget={(model) => void forget(model)} />
          {pageModels > 0 && (
            <Row label="Page recognition" detail={megabytes(pageModels)}>
              <Confirm
                label="Remove"
                asks={chosen.askRemove}
                onConfirm={() => void forgetPages()}
              />
            </Row>
          )}
          {persisted === false && (
            <Row
              label="Keep it for good"
              info="A browser short of space may clear what a site keeps. Asking it not to makes the voices and texts stay."
            >
              <Button
                variant="outline"
                size="lg"
                onClick={() =>
                  void navigator.storage.persist().then(setPersisted)
                }
              >
                Ask the browser
              </Button>
            </Row>
          )}
          <Row
            label="Everything"
            info="The voices, the texts and these settings."
          >
            <Confirm
              label="Remove everything"
              onConfirm={() => {
                void forget().then(forgetPages)
                void removeAllTexts()
                settings.reset()
              }}
            />
          </Row>
          <Row label="Settings">
            <Confirm label="Reset" onConfirm={() => settings.reset()} />
          </Row>
        </Section>

        {/* Touch screens have no keys to press. */}
        <Section title="Keyboard" className="pointer-coarse:hidden">
          <div className="py-3">
            <ShortcutList />
          </div>
        </Section>

        <nav className="flex flex-wrap gap-x-5 gap-y-2 text-muted-foreground">
          <Link href="/">About Reader</Link>
          <Link href="/voices/">Voices compared</Link>
          <Link href="/legal/">Privacy and terms</Link>
          <Link href={import.meta.env.VITE_SOURCE_URL}>Source code</Link>
          <Link href="/licenses.txt">Licences</Link>
        </nav>
      </div>
    </div>
  )
}
