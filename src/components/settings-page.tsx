import { ArrowLeft, X } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"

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
import { hrefOf, navigate } from "@/lib/router"
import { type Settings, settings, useSettings } from "@/lib/settings"
import { textSizes } from "@/lib/text-size"
import { findVoice, type ModelId, modelOf } from "@/speech/catalog"
import { forgetModels, keptModels } from "@/speech/files"
import { type Language, LANGUAGE_CODES, LANGUAGES } from "@/speech/languages"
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

const BY_NAME = LANGUAGE_CODES.toSorted((a, b) =>
  LANGUAGES[a].name.localeCompare(LANGUAGES[b].name)
)

const megabytes = (amount: number) =>
  amount >= 1000
    ? `${(amount / 1000).toFixed(1)} GB`
    : `${Math.max(1, Math.round(amount))} MB`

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
    player.stop()
    await forgetModels(model)
    setKept(await keptModels())
    // The voice in memory is still there; one that is gone is found missing
    // at the next reading.
    player.setPreferences({
      voice: chosen.voice,
      byLanguage: chosen.voices,
      language: chosen.language,
    })
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-8 px-6 pt-8 pb-24 text-xs/relaxed">
        <div className="flex flex-col gap-3">
          <a
            href={hrefOf("reader")}
            onClick={(event) => {
              event.preventDefault()
              navigate("reader")
            }}
            className="flex w-fit items-center gap-1 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-3" aria-hidden="true" />
            Back to the text
          </a>
          <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
          <p className="max-w-prose text-muted-foreground">
            Kept in this browser and nowhere else, so each device you use has
            settings of its own.
          </p>
        </div>

        <Section title="Voice">
          <Row
            label="Usual voice"
            detail="Reads every text whose language has no voice of its own."
          >
            <Button variant="outline" onClick={() => onVoices(null)}>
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
                <Button variant="outline" onClick={() => onVoices(language)}>
                  {voice === null
                    ? "Choose"
                    : `${voice.voice.name} · ${voice.model.name}`}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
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
            label="Language of the texts"
            detail="Reader tells the language of each text by itself. Set one if it gets yours wrong."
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
            <Choice
              label="Typeface"
              value={chosen.typeface}
              options={["sans", "serif"] as const}
              name={(value) => (value === "sans" ? "Sans-serif" : "Serif")}
              onChange={(typeface) => set({ typeface })}
            />
          </Row>
          <Toggle
            label="Light up the word being read"
            checked={chosen.highlightWord}
            onChange={(highlightWord) => set({ highlightWord })}
          />
          <Toggle
            label="Light up the sentence being read"
            checked={chosen.highlightSentence}
            onChange={(highlightSentence) => set({ highlightSentence })}
          />
          <Toggle
            label="Keep the line being read in sight"
            detail="Until you scroll away; Follow reading brings it back."
            checked={chosen.follow}
            onChange={(follow) => set({ follow })}
          />
        </Section>

        <Section title="Appearance">
          <Row label="Theme">
            <Choice
              label="Theme"
              value={chosen.theme}
              options={["system", "light", "dark"] as const}
              name={(value) =>
                ({ system: "As the system", light: "Light", dark: "Dark" })[
                  value
                ]
              }
              onChange={(theme) => set({ theme })}
            />
          </Row>
        </Section>

        <Section title="This device">
          <Row
            label="Run the voices on"
            detail={
              state.setup === null
                ? "The graphics card is several times faster where the browser can use it."
                : `Now on the ${state.setup.device === "webgpu" ? "graphics card" : "processor"}. The graphics card is several times faster where the browser can use it; Kitten TTS always runs on the processor.`
            }
          >
            <Choice
              label="Run the voices on"
              value={chosen.device}
              options={["auto", "webgpu", "wasm"] as const}
              name={(value) =>
                ({
                  auto: "Whichever is best",
                  webgpu: "The graphics card",
                  wasm: "The processor",
                })[value]
              }
              onChange={(device) => set({ device })}
            />
          </Row>
        </Section>

        <Section title="Library">
          <Toggle
            label="Keep the texts I read"
            detail="In this browser, with how far each was read, so that a text is still here after the page closes."
            checked={chosen.keepTexts}
            onChange={(keepTexts) => set({ keepTexts })}
          />
          <Row
            label={
              entries === null
                ? "Texts kept"
                : `${entries.length} ${entries.length === 1 ? "text" : "texts"} kept`
            }
          >
            <Button
              variant="outline"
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
        </Section>

        <Section title="Storage">
          {kept !== null && kept.size === 0 && (
            <Row label="No voice is downloaded yet." />
          )}
          {[...(kept ?? [])].map(([model, size]) => (
            <Row
              key={model}
              label={modelOf(model).name}
              detail={megabytes(size)}
            >
              <Confirm label="Remove" onConfirm={() => void forget(model)} />
            </Row>
          ))}
          {persisted === false && (
            <Row
              label="Keep it for good"
              detail="A browser short of space may clear what a site keeps. Asking it not to makes the voices and texts stay."
            >
              <Button
                variant="outline"
                onClick={() =>
                  void navigator.storage.persist().then(setPersisted)
                }
              >
                Ask the browser
              </Button>
            </Row>
          )}
          <Row
            label="Everything Reader keeps here"
            detail="The voices, the texts and these settings."
          >
            <Confirm
              label="Remove everything"
              onConfirm={() => {
                void forget()
                void removeAllTexts()
                settings.reset()
              }}
            />
          </Row>
        </Section>

        {/* Touch screens have no keys to press. */}
        <Section title="Keyboard" className="pointer-coarse:hidden">
          <div className="py-3">
            <ShortcutList />
          </div>
        </Section>

        <Section title="About">
          <p className="py-3 text-muted-foreground">
            Reader is free software under the GNU General Public License,
            version 3 or later. Its{" "}
            <Link href={import.meta.env.VITE_SOURCE_URL}>source code</Link> is
            on GitHub, and the <Link href="/licenses.txt">licences</Link> of the
            code it includes are with this site. The{" "}
            <Link href="/voices/">guide</Link> compares the voices, and{" "}
            <Link href="/legal/">Privacy and terms</Link> says what happens to
            your data: it stays here.
          </p>
          <Row label="Settings as Reader starts out">
            <Confirm
              label="Reset settings"
              onConfirm={() => settings.reset()}
            />
          </Row>
        </Section>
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
      <h2 className="border-b pb-2 text-sm font-medium">{title}</h2>
      <div className="divide-y">{children}</div>
    </section>
  )
}

function Row({
  label,
  detail,
  children,
}: {
  label: string
  detail?: string
  children?: ReactNode
}) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 py-2.5">
      <div className="flex min-w-0 flex-col">
        <span className="text-foreground">{label}</span>
        {detail !== undefined && (
          <span className="max-w-prose text-muted-foreground">{detail}</span>
        )}
      </div>
      {children !== undefined && (
        <div className="flex shrink-0 items-center gap-1.5">{children}</div>
      )}
    </div>
  )
}

function Toggle({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string
  detail?: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <Row label={label} {...(detail !== undefined && { detail })}>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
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
      <SelectTrigger aria-label={label} className="min-w-36">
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
        onClick={() => {
          setAsking(false)
          onConfirm()
        }}
      >
        Yes, {label.toLowerCase()}
      </Button>
      <Button variant="ghost" onClick={() => setAsking(false)}>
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
      className="text-foreground underline decoration-foreground/30 underline-offset-3 hover:decoration-foreground"
    >
      {children}
    </a>
  )
}
