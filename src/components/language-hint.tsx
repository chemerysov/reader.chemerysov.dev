import { X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { handheld } from "@/lib/device"
import { settings, useSettings } from "@/lib/settings"
import {
  downloadOf,
  findVoice,
  modelsFor,
  voiceFor,
  voicesFor,
} from "@/speech/catalog"
import { type Language, LANGUAGES } from "@/speech/languages"

type LanguageHintProps = {
  /** The language of the text that is open. */
  language: Language
  /** Opens the voices on this language, to choose among all that speak it. */
  onVoices: () => void
  onDismiss: () => void
}

/**
 * Says that the voice was not made for the language of the text and can only
 * approximate it, and offers one that speaks it where there is one.
 */
export function LanguageHint({
  language,
  onVoices,
  onDismiss,
}: LanguageHintProps) {
  const chosen = useSettings()
  const { ref, native } = voiceFor(
    { voice: chosen.voice, byLanguage: chosen.voices },
    language
  )
  if (native) {
    return null
  }
  const voice = findVoice(ref)!.voice
  // A computer is offered the first model that speaks the language; a phone
  // the one with the least to download.
  const speakers = modelsFor(language)
  const better = handheld
    ? speakers.reduce<(typeof speakers)[number] | undefined>(
        (least, model) =>
          least === undefined ||
          downloadOf(model, "wasm", language) <
            downloadOf(least, "wasm", language)
            ? model
            : least,
        undefined
      )
    : speakers[0]
  const offered =
    better === undefined
      ? undefined
      : (voicesFor(better, language).find(
          (each) => each.gender === voice.gender
        ) ?? voicesFor(better, language)[0])
  const name = LANGUAGES[language].name

  return (
    <div className="pointer-events-auto flex max-w-full animate-in items-center gap-2 rounded-xl border bg-popover/90 py-1.5 pr-1.5 pl-3 text-xs shadow-lg shadow-black/5 backdrop-blur-md duration-200 fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none dark:shadow-black/40">
      <p className="min-w-0 text-muted-foreground">
        {better === undefined
          ? `${voice.name} was not made for ${name} and can only approximate it. No voice here speaks it yet.`
          : `${voice.name} was not made for ${name} and can only approximate it.`}
      </p>
      {better !== undefined && offered !== undefined && (
        <Button
          variant="secondary"
          size="sm"
          className="shrink-0"
          onClick={() =>
            settings.set({
              voices: {
                ...chosen.voices,
                [language]: { model: better.id, voice: offered.id },
              },
            })
          }
        >
          Use {better.name}, {downloadOf(better, "webgpu", language)} MB
        </Button>
      )}
      {better !== undefined && (
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 max-sm:hidden"
          onClick={onVoices}
        >
          Other voices
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Dismiss"
        className="shrink-0"
        onClick={onDismiss}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}
