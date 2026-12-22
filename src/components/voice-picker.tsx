import { cn } from "cn"
import { Check, Download, Play, Square } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { settings, useSettings } from "@/lib/settings"
import {
  downloadOf,
  findVoice,
  languagesOf,
  type Model,
  MODELS,
  type Voice,
  voiceFor,
  voicesFor,
} from "@/speech/catalog"
import { keptModels } from "@/speech/files"
import { byName, type Language, LANGUAGES } from "@/speech/languages"
import { SAMPLES } from "@/speech/samples"
import type { PlayerState, SpeechPlayer } from "@/speech/speech-player"

type VoicePickerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  player: SpeechPlayer
  state: PlayerState
  /** The language to open on: that of the text, once it is known. */
  language: Language | null
  /** The opening words of the text that is open, to hear a voice read. */
  excerpt: string
}

// Every language some model has a voice for, by name.
const SPOKEN = byName([...new Set(MODELS.flatMap(languagesOf))])

/**
 * Chooses the voice, model by model, for one language at a time. The usual
 * voice reads every text; a voice chosen for another language reads the
 * texts in that language.
 */
export function VoicePicker({
  open,
  onOpenChange,
  player,
  state,
  language,
  excerpt,
}: VoicePickerProps) {
  const chosen = useSettings()
  const usual = findVoice(chosen.voice)
  const home = usual?.voice.languages[0] ?? "en"
  // Opens on the language of the text, which is the one a voice is wanted
  // for.
  const [shown, setShown] = useState<Language>(language ?? home)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setShown(language ?? home)
    }
  }
  // The usual voice is chosen among the voices of its own language; any
  // other language gets a voice of its own.
  const own = usual?.voice.languages.includes(shown) !== true
  const current = voiceFor(
    { voice: chosen.voice, byLanguage: chosen.voices },
    shown
  )

  const [kept, setKept] = useState<Map<string, number>>(new Map())
  // Counted when the voices open, and again when a download has ended.
  const { status } = state
  useEffect(() => {
    if (open && status !== "loading") {
      void keptModels().then(setKept)
    }
  }, [open, status])

  function choose(model: Model, voice: Voice) {
    const ref = { model: model.id, voice: voice.id }
    if (own) {
      settings.set({ voices: { ...chosen.voices, [shown]: ref } })
    } else {
      // A voice chosen earlier for this language would hide the new one.
      const { [shown]: _, ...others } = chosen.voices
      settings.set({ voice: ref, voices: others })
    }
  }

  // The model of the voice now chosen comes first, so that it is in sight.
  const ordered = [
    ...MODELS.filter((model) => model.id === current.ref.model),
    ...MODELS.filter((model) => model.id !== current.ref.model),
  ]

  const sampling = state.sample && (state.status === "playing" || state.pending)
  const sample =
    language === shown && excerpt !== "" ? excerpt : (SAMPLES[shown] ?? null)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100svh-2rem)] flex-col gap-4 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Voices</DialogTitle>
          <DialogDescription>
            Every voice runs on this device. The{" "}
            <a
              href="/voices/"
              target="_blank"
              rel="noreferrer"
              className="text-foreground underline decoration-foreground/30 underline-offset-3 hover:decoration-foreground"
            >
              guide
            </a>{" "}
            compares the models.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={shown}
            onValueChange={(value: Language | null) => {
              if (value !== null) {
                setShown(value)
              }
            }}
          >
            <SelectTrigger aria-label="Language" className="w-40 max-sm:flex-1">
              <SelectValue>
                {(value: Language) => LANGUAGES[value].name}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SPOKEN.map((each) => (
                <SelectItem key={each} value={each}>
                  {LANGUAGES[each].name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="min-w-0 flex-1 text-muted-foreground max-sm:order-last max-sm:basis-full">
            {own
              ? `Reads the texts in ${LANGUAGES[shown].name}.`
              : "Reads every text, unless its language has a voice of its own."}
          </p>
          <Button
            variant="outline"
            disabled={sample === null && !sampling}
            title={
              sample === null
                ? `Open a text in ${LANGUAGES[shown].name} to hear a voice read it.`
                : undefined
            }
            onClick={() => {
              if (sampling) {
                player.stop()
              } else if (sample !== null) {
                player.sample(sample)
              }
            }}
          >
            {sampling ? (
              <Square className="fill-current" aria-hidden="true" />
            ) : (
              <Play className="fill-current" aria-hidden="true" />
            )}
            {sampling ? "Stop" : "Listen"}
          </Button>
        </div>
        <div className="-mx-4 flex min-h-0 flex-col gap-5 overflow-y-auto px-4 pb-1">
          {ordered.map((model) => {
            const voices = voicesFor(model, shown)
            if (voices.length === 0) {
              return null
            }
            const megabytes = downloadOf(
              model,
              state.setup?.device === "wasm" ? "wasm" : "webgpu",
              shown
            )
            return (
              <section key={model.id} className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="font-medium text-foreground">{model.name}</h3>
                  <p className="flex shrink-0 items-center gap-1 text-muted-foreground tabular-nums">
                    {kept.has(model.id) ? (
                      <>
                        <Check className="size-3" aria-hidden="true" />
                        In this browser
                      </>
                    ) : (
                      <>
                        <Download className="size-3" aria-hidden="true" />
                        {megabytes} MB
                      </>
                    )}
                  </p>
                </div>
                <p className="-mt-1.5 text-muted-foreground">{model.summary}</p>
                <ul
                  aria-label={`${model.name} voices`}
                  className="grid grid-cols-2 gap-1.5 sm:grid-cols-3"
                >
                  {voices.map((voice) => {
                    const selected =
                      current.ref.model === model.id &&
                      current.ref.voice === voice.id
                    return (
                      <li key={voice.id} className="flex">
                        <button
                          type="button"
                          aria-pressed={selected}
                          onClick={() => choose(model, voice)}
                          className={cn(
                            "flex min-h-11 w-full flex-col justify-center rounded-md border px-2.5 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                            selected
                              ? "border-primary bg-primary/8"
                              : "hover:bg-muted"
                          )}
                        >
                          <span className="font-medium text-foreground">
                            {voice.name}
                          </span>
                          <span className="text-muted-foreground">
                            {describe(voice, shown)}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function describe(voice: Voice, language: Language): string {
  if (voice.note !== undefined) {
    return voice.note
  }
  const sex = voice.gender === "female" ? "Female" : "Male"
  // A voice named for its sex says something else about itself.
  if (voice.name.startsWith(sex)) {
    return `Speaks ${voice.languages.length} languages`
  }
  if (language === "en") {
    return `${sex}, ${voice.british === true ? "British" : "American"}`
  }
  return sex
}
