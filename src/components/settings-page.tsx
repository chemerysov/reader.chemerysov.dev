import { X } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"

import { Segments } from "@/components/appearance-menu"
import { Info } from "@/components/info"
import { ShortcutList } from "@/components/shortcuts-dialog"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { exportTexts, removeAllTexts, useEntries } from "@/lib/library"
import { megabytes } from "@/lib/megabytes"
import { keptPageModels } from "@/pdf/models"
import { forgetVision, useVision } from "@/pdf/vision"
import { type Settings, settings, useSettings } from "@/lib/settings"
import { textSizes } from "@/lib/text-size"
import { findVoice, type ModelId, modelOf } from "@/speech/catalog"
import { keptModels } from "@/speech/files"
import {
  byName,
  type Language,
  LANGUAGE_CODES,
  LANGUAGES,
} from "@/speech/languages"
import type { PlayerState, SpeechPlayer } from "@/speech/speech-player"
import { formatSpeed, speeds } from "@/speech/speed"

type SettingsPageProps = {
  player: SpeechPlayer
  state: PlayerState
  textSize: number
  onTextSize: (size: number) => void
  /** Opens the voices, for the usual voice or for a language. */
  onVoices: (language: Language | null) => void
}

const BY_NAME = byName(LANGUAGE_CODES)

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
  const usual = findVoice(chosen.voice)
  const entries = useEntries()

  // What this browser keeps, counted again after each removal.
  const [kept, setKept] = useState<Map<ModelId, number> | null>(null)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted)
  }, [])
  // The voices are counted on arrival, and again when a download has ended.
  const { status } = state
  useEffect(() => {
    if (status !== "loading") {
      void keptModels().then(setKept)
    }
  }, [status])

  async function forget(model?: ModelId) {
    await player.forget(model)
    setKept(await keptModels())
  }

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

        <Section title="Voice">
          <Row label="Voice">
            <Button variant="outline" size="lg" onClick={() => onVoices(null)}>
              {usual === null
                ? "Choose"
                : `${usual.voice.name} · ${usual.model.name}`}
            </Button>
          </Row>
          {LANGUAGE_CODES.map((language) => {
            const ref = chosen.voices[language]
            if (ref === undefined) {
              return null
            }
            const voice = findVoice(ref)
            const name = LANGUAGES[language].name
            return (
              <Row key={language} label={`${name} texts`}>
                <Button
                  variant="outline"
                  size="lg"
                  onClick={() => onVoices(language)}
                >
                  {voice === null
                    ? "Choose"
                    : `${voice.voice.name} · ${voice.model.name}`}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label={`Use the usual voice for ${name}`}
                  onClick={() => {
                    const { [language]: _, ...others } = chosen.voices
                    set({ voices: others })
                  }}
                >
                  <X aria-hidden="true" />
                </Button>
              </Row>
            )
          })}
          <Row
            label="Language"
            info="Reader tells the language of each text by itself. Set one if it gets yours wrong."
          >
            <Choice
              label="Language of the texts"
              value={chosen.language}
              options={["auto", ...BY_NAME]}
              name={(value) =>
                value === "auto" ? "Tell from the text" : LANGUAGES[value].name
              }
              onChange={(language) => set({ language })}
            />
          </Row>
          <Row
            label="Run on"
            info={`${
              state.setup === null
                ? ""
                : `Now on the ${state.setup.device === "webgpu" ? "graphics card" : "processor"}. `
            }The graphics card is several times faster where the browser can use it. Kitten TTS always runs on the processor.`}
          >
            <Choice
              label="Run the voices on"
              value={chosen.device}
              options={["auto", "webgpu", "wasm"] as const}
              name={(value) =>
                ({
                  auto: "Whichever is best",
                  webgpu: "Graphics card",
                  wasm: "Processor",
                })[value]
              }
              onChange={(device) => set({ device })}
            />
          </Row>
        </Section>

        <Section title="Reading">
          <Row label="Speed">
            <Choice
              label="Speed"
              value={state.speed}
              options={speeds.values}
              name={formatSpeed}
              onChange={(speed) => player.setSpeed(speed)}
            />
          </Row>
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
          <Row label="Theme">
            <div className="w-44">
              <Segments
                label="Theme"
                value={chosen.theme}
                options={
                  [
                    ["system", "Auto"],
                    ["light", "Light"],
                    ["dark", "Dark"],
                  ] as const
                }
                onChange={(theme) => set({ theme })}
              />
            </div>
          </Row>
          <Toggle
            label="Highlight the word"
            checked={chosen.highlightWord}
            onChange={(highlightWord) => set({ highlightWord })}
          />
          <Toggle
            label="Highlight the sentence"
            checked={chosen.highlightSentence}
            onChange={(highlightSentence) => set({ highlightSentence })}
          />
          <Toggle
            label="Follow the reading"
            info="The page keeps the line being read in sight until you scroll away."
            checked={chosen.follow}
            onChange={(follow) => set({ follow })}
          />
          <Toggle
            label="Read reference numbers"
            info="The numbers that point to a note or a source, such as [1] or a raised 1."
            checked={chosen.readMarks}
            onChange={(readMarks) => set({ readMarks })}
          />
          <Toggle
            label="Read text in brackets"
            info="What stands in ( ) or [ ]."
            checked={chosen.readBrackets}
            onChange={(readBrackets) => set({ readBrackets })}
          />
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
          {[...(kept ?? [])].map(([model, size]) => (
            <Row
              key={model}
              label={modelOf(model).name}
              detail={megabytes(size)}
            >
              <Confirm label="Remove" onConfirm={() => void forget(model)} />
            </Row>
          ))}
          {pageModels > 0 && (
            <Row label="Page recognition" detail={megabytes(pageModels)}>
              <Confirm label="Remove" onConfirm={() => void forgetPages()} />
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

function Section({
  title,
  className,
  children,
}: {
  title: string
  className?: string
  children: ReactNode
}) {
  return (
    <section className={className}>
      <h2 className="border-b pb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {title}
      </h2>
      <div className="divide-y">{children}</div>
    </section>
  )
}

function Row({
  label,
  detail,
  info,
  children,
}: {
  label: string
  /** A figure that goes with the label. */
  detail?: string
  /** What an info mark beside the label says. */
  info?: string
  children?: ReactNode
}) {
  return (
    <div className="flex min-h-13 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="text-foreground">{label}</span>
        {detail !== undefined && (
          <span className="text-muted-foreground tabular-nums">{detail}</span>
        )}
        {info !== undefined && <Info about={label}>{info}</Info>}
      </div>
      {children !== undefined && (
        <div className="flex shrink-0 items-center gap-1.5">{children}</div>
      )}
    </div>
  )
}

function Toggle({
  label,
  info,
  checked,
  onChange,
}: {
  label: string
  info?: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <Row label={label} {...(info !== undefined && { info })}>
      <Switch
        checked={checked}
        onCheckedChange={onChange}
        aria-label={label}
        // The switch is drawn in pixels; here it grows with the rest.
        className="data-[size=default]:h-[1.0375rem] data-[size=default]:w-7"
      />
    </Row>
  )
}

function Choice<T extends string | number>({
  label,
  value,
  options,
  name,
  onChange,
}: {
  label: string
  value: T
  options: readonly T[]
  name: (value: T) => string
  onChange: (value: T) => void
}) {
  return (
    <Select
      value={value}
      onValueChange={(next: T | null) => {
        if (next !== null) {
          onChange(next)
        }
      }}
    >
      <SelectTrigger aria-label={label} className="h-8 min-w-44">
        <SelectValue>{(shown: T) => name(shown)}</SelectValue>
      </SelectTrigger>
      <SelectContent align="end">
        {options.map((option) => (
          <SelectItem key={option} value={option}>
            {name(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

// What cannot be undone is asked about once more, in place.
function Confirm({
  label,
  disabled,
  onConfirm,
}: {
  label: string
  disabled?: boolean
  onConfirm: () => void
}) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <Button
        variant="outline"
        size="lg"
        disabled={disabled ?? false}
        onClick={() => setAsking(true)}
      >
        {label}
      </Button>
    )
  }
  return (
    <>
      <Button
        variant="destructive"
        size="lg"
        onClick={() => {
          setAsking(false)
          onConfirm()
        }}
      >
        Yes, {label.toLowerCase()}
      </Button>
      <Button variant="ghost" size="lg" onClick={() => setAsking(false)}>
        Cancel
      </Button>
    </>
  )
}

function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="hover:text-foreground"
    >
      {children}
    </a>
  )
}
