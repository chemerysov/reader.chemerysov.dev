import { X } from "lucide-react"
import { type ReactNode, useState } from "react"

import { Segments } from "@/components/appearance-menu"
import { Info } from "@/components/info"
import { SpeedSelect } from "@/components/speed-menu"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { megabytes } from "@/lib/megabytes"
import { type Settings, settings, useSettings } from "@/lib/settings"
import { findVoice, type ModelId, modelOf } from "@/speech/catalog"
import {
  byName,
  type Language,
  LANGUAGE_CODES,
  LANGUAGES,
} from "@/speech/languages"
import type { Player, PlayerState } from "@/speech/speech-player"

// What the settings are made of, in the app and in the browser extension,
// whose page has the settings a web page's reading can use.

const BY_NAME = byName(LANGUAGE_CODES)

const set = (changes: Partial<Settings>) => settings.set(changes)

/** The voices, the language of the texts and where the models run. */
export function VoiceSection({
  state,
  onVoices,
}: {
  state: PlayerState
  /** Opens the voices, for the usual voice or for a language. */
  onVoices: (language: Language | null) => void
}) {
  const chosen = useSettings()
  const usual = findVoice(chosen.voice)
  return (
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
  )
}

export function SpeedRow({
  player,
  state,
}: {
  player: Pick<Player, "setSpeed">
  state: PlayerState
}) {
  return (
    <Row label="Speed">
      <SpeedSelect
        speed={state.speed}
        onChange={(speed) => player.setSpeed(speed)}
      />
    </Row>
  )
}

export function ThemeRow() {
  const chosen = useSettings()
  return (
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
  )
}

/** What a reading lights up and follows. */
export function ReadingToggles() {
  const chosen = useSettings()
  return (
    <>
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
    </>
  )
}

// What is read of a text beside its running text, each a switch that starts
// on. Those of a web page alone are the extension's.
const READS: [
  key: Extract<keyof Settings, `read${string}`>,
  label: string,
  info: string | null,
  only: "app" | "page" | null,
][] = [
  [
    "readAround",
    "Menus and footers",
    "What stands around a page's text: its header, menus, sidebars and footer.",
    "page",
  ],
  ["readButtons", "Buttons", null, "page"],
  [
    "readHidden",
    "Notes that open",
    "What a page shows under the mouse or on a press, and its closed sections. Each opens while it is read.",
    "page",
  ],
  [
    "readMarks",
    "Reference numbers",
    "The numbers that point to a note or a source, such as [1] or a raised 1.",
    null,
  ],
  ["readBrackets", "Text in brackets", "What stands in ( ) or [ ].", null],
  ["readFootnotes", "Footnotes", null, null],
  [
    "readReferences",
    "Lists of sources",
    "The sources at the end of a PDF or a web page.",
    null,
  ],
  ["readTables", "Tables", null, null],
  [
    "readCharts",
    "Charts",
    "The labels of a chart with their figures, in a PDF or a web page.",
    null,
  ],
  ["readFormulas", "Formulas", "In a PDF or a web page.", null],
  [
    "readCaptions",
    "Captions",
    "What stands under a figure or a table of a PDF or a web page.",
    null,
  ],
  ["readPictures", "Descriptions of pictures", null, null],
  [
    "readRunning",
    "Page headers and footers",
    "What stands at the top and the bottom of every page of a PDF, and the page numbers.",
    "app",
  ],
]

/** What of a text is read, or of a web page. */
export function ReadsSection({ page = false }: { page?: boolean }) {
  const chosen = useSettings()
  return (
    <Section title="What is read">
      {READS.filter(
        ([, , , only]) => only === null || only === (page ? "page" : "app")
      ).map(([key, label, info]) => (
        <Toggle
          key={key}
          label={label}
          {...(info !== null && { info })}
          checked={chosen[key]}
          onChange={(read) => set({ [key]: read })}
        />
      ))}
    </Section>
  )
}

/** A row for each model kept, with its size and a way to remove it. */
export function ModelRows({
  kept,
  onForget,
}: {
  kept: Map<ModelId, number> | null
  onForget: (model: ModelId) => void
}) {
  const { askRemove } = useSettings()
  return [...(kept ?? [])].map(([model, size]) => (
    <Row key={model} label={modelOf(model).name} detail={megabytes(size)}>
      <Confirm
        label="Remove"
        asks={askRemove}
        onConfirm={() => onForget(model)}
      />
    </Row>
  ))
}

export function Section({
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

export function Row({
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

export function Toggle({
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

export function Choice<T extends string | number>({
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
export function Confirm({
  label,
  disabled,
  asks = true,
  onConfirm,
}: {
  label: string
  disabled?: boolean
  /** Not, where the reader asked not to be. */
  asks?: boolean
  onConfirm: () => void
}) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <Button
        variant="outline"
        size="lg"
        disabled={disabled ?? false}
        onClick={() => (asks ? setAsking(true) : onConfirm())}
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

export function Link({
  href,
  children,
}: {
  href: string
  children: ReactNode
}) {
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
