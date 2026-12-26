import { cn } from "cn"
import { Check, Download, Play, Square, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"

import { Info } from "@/components/info"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { megabytes } from "@/lib/megabytes"
import { settings, useSettings } from "@/lib/settings"
import {
  downloadOf,
  findVoice,
  languagesOf,
  type Model,
  type ModelId,
  MODELS,
  type Voice,
  voiceFor,
  voicesFor,
} from "@/speech/catalog"
import { keptModels } from "@/speech/files"
import { byName, type Language, LANGUAGES } from "@/speech/languages"
import { SAMPLES } from "@/speech/samples"
import type { Player, PlayerState } from "@/speech/speech-player"

type VoicePickerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  player: Pick<Player, "forget" | "sample" | "stop">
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

  const [kept, setKept] = useState<Map<ModelId, number>>(new Map())
  // The model whose removal is being asked about once more.
  const [removing, setRemoving] = useState<ModelId | null>(null)
  async function forget(model: ModelId) {
    setRemoving(null)
    await player.forget(model)
    setKept(await keptModels())
  }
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
      <DialogContent className="flex max-h-[calc(100svh-2rem)] flex-col gap-4 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-base">Voices</DialogTitle>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <Select
            value={shown}
            onValueChange={(value: Language | null) => {
              if (value !== null) {
                setShown(value)
              }
            }}
          >
            <SelectTrigger aria-label="Language" className="h-8 w-44">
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
          <Info about="the voice for a language">
            {own
              ? `The voice chosen here reads the texts in ${LANGUAGES[shown].name}.`
              : "The voice chosen here reads every text, unless its language has a voice of its own."}
          </Info>
          <Button
            variant="outline"
            size="lg"
            className="ml-auto"
            disabled={sample === null && !sampling}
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
        <div className="-mx-4 flex min-h-0 flex-col gap-6 overflow-y-auto px-4 pb-1">
          {ordered.map((model) => {
            const voices = voicesFor(model, shown)
            if (voices.length === 0) {
              return null
            }
            const download = downloadOf(
              model,
              state.setup?.device === "wasm" ? "wasm" : "webgpu",
              shown
            )
            return (
              <section key={model.id} className="flex flex-col gap-2">
                <div className="flex min-h-7 items-center gap-1.5">
                  <h3 className="text-sm font-medium text-foreground">
                    {model.name}
                  </h3>
                  <Info about={model.name}>
                    <p>{model.summary}</p>
                    {model.grades !== undefined && (
                      <p>
                        {model.grades.about}{" "}
                        <a
                          href={model.grades.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-foreground underline decoration-foreground/30 underline-offset-3 hover:decoration-foreground"
                        >
                          The grades
                        </a>
                      </p>
                    )}
                  </Info>
                  <div className="ml-auto flex shrink-0 items-center gap-1.5 text-muted-foreground tabular-nums">
                    {removing === model.id ? (
                      <>
                        <Button
                          variant="destructive"
                          onClick={() => void forget(model.id)}
                        >
                          Remove
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() => setRemoving(null)}
                        >
                          Keep
                        </Button>
                      </>
                    ) : kept.has(model.id) ? (
                      <>
                        <Check className="size-3.5" aria-hidden="true" />
                        Downloaded
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Remove ${model.name} from this browser`}
                                onClick={() => {
                                  if (chosen.askRemove) {
                                    setRemoving(model.id)
                                  } else {
                                    void forget(model.id)
                                  }
                                }}
                              />
                            }
                          >
                            <Trash2 aria-hidden="true" />
                          </TooltipTrigger>
                          <TooltipContent>
                            Remove, {megabytes(kept.get(model.id) ?? 0)}
                          </TooltipContent>
                        </Tooltip>
                      </>
                    ) : (
                      <>
                        <Download className="size-3.5" aria-hidden="true" />
                        {megabytes(download)}
                      </>
                    )}
                  </div>
                </div>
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
                            "flex min-h-12 w-full flex-col justify-center rounded-md border px-3 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                            selected
                              ? "border-primary bg-primary/8"
                              : "hover:bg-muted"
                          )}
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span className="font-medium text-foreground">
                              {voice.name}
                            </span>
                            {voice.grade !== undefined && (
                              <span
                                className={cn(
                                  "shrink-0 rounded-sm px-1.5 text-[0.6875rem] font-semibold tabular-nums",
                                  voice.grade.startsWith("A")
                                    ? "bg-primary/12 text-primary"
                                    : "bg-muted text-muted-foreground"
                                )}
                              >
                                <span className="sr-only">Grade </span>
                                {voice.grade}
                              </span>
                            )}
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
