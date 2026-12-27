// The settings on the page being read: the bar opens up to hold them, and the
// voices take their place in it when they are asked for.

import { cn } from "cn"
import { ArrowLeft } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { VoiceChoice } from "@/components/voice-picker"
import type { Language } from "@/speech/languages"
import type { PlayerState } from "@/speech/speech-player"

import type { RemotePlayer } from "./remote-player"
import { SettingsSections } from "./settings-sections"

// How long the bar takes to open or close, in milliseconds, as below.
const TAKES = 300

export function SettingsPanel({
  open,
  focused,
  player,
  state,
  excerpt,
}: {
  open: boolean
  /** Takes the focus as it opens, for whoever goes by the keyboard. */
  focused: boolean
  player: RemotePlayer
  state: PlayerState
  /** Words of the page, to hear a voice read. */
  excerpt: string
}) {
  const panel = useRef<HTMLElement>(null)
  // Kept until the bar has closed over it.
  const [held, setHeld] = useState(open)
  const [voices, setVoices] = useState<{ language: Language | null } | null>(
    null
  )
  if (open && !held) {
    setHeld(true)
    setVoices(null)
  }
  useEffect(() => {
    if (open) {
      return undefined
    }
    const timer = setTimeout(() => setHeld(false), TAKES)
    return () => clearTimeout(timer)
  }, [open])
  useEffect(() => {
    if (open && focused) {
      panel.current?.focus({ preventScroll: true })
    }
  }, [open, focused])

  function leaveVoices() {
    if (state.sample) {
      player.stop()
    }
    setVoices(null)
  }

  if (!held) {
    return null
  }
  return (
    <div
      inert={!open}
      className={cn(
        // Never narrower than the closed bar, from which it widens.
        "grid min-w-full transition-[grid-template-rows,width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none starting:w-[min(22rem,calc(100vw-2rem))] starting:grid-rows-[0fr]",
        open
          ? "w-[min(28rem,calc(100vw-2rem))] grid-rows-[1fr]"
          : "w-[min(22rem,calc(100vw-2rem))] grid-rows-[0fr]"
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <section
          ref={panel}
          tabIndex={-1}
          aria-label="Settings"
          className={cn(
            // Low enough for the line being read, a third of the way down
            // the window, to stay in sight above it.
            "h-[clamp(10rem,66dvh_-_8rem,32rem)] border-b text-sm transition-opacity duration-200 outline-none motion-reduce:transition-none starting:opacity-0",
            !open && "opacity-0"
          )}
        >
          {voices === null ? (
            <div className="flex h-full flex-col gap-8 overflow-y-auto overscroll-contain px-4 pt-5 pb-6 sm:px-5">
              <SettingsSections
                player={player}
                state={state}
                speed={false}
                onVoices={(language) => setVoices({ language })}
              />
            </div>
          ) : (
            <div className="flex h-full flex-col gap-3 overscroll-contain px-4 pt-3">
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Back to the settings"
                  onClick={leaveVoices}
                >
                  <ArrowLeft aria-hidden="true" />
                </Button>
                <h2 className="text-sm font-medium text-foreground">Voices</h2>
              </div>
              <VoiceChoice
                player={player}
                state={state}
                language={voices.language}
                excerpt={excerpt}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
