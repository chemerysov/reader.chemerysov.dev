// Lets the landing page be listened to. The page is complete without this
// script, which then leaves its button hidden.

import { CSPProvider } from "@base-ui/react/csp-provider"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { TooltipProvider } from "@/components/ui/tooltip"
import { DEFAULT_VOICE } from "@/speech/catalog"
import { NO_SKIPS } from "@/speech/skips"
import { SpeechPlayer } from "@/speech/speech-player"

import { Listening } from "./listening"
import { PIECES, startRecording } from "./recording"

const pieces = [...document.querySelectorAll("[data-narrated]")]
const start = document.querySelector<HTMLButtonElement>("[data-listen]")
const main = document.querySelector("main")
// The recording reads the page as it was when it was made; a page whose text
// has changed since, as a browser's translation changes it, is not read.
const current =
  pieces.length === PIECES.length &&
  pieces.every((piece, i) => piece.textContent === PIECES[i])
document.documentElement.dataset["narration"] = current ? "current" : "stale"

if (current && start !== null && main !== null) {
  const root = document.createElement("div")
  // Read selection is placed in it, by the page's own measure.
  root.className = "absolute inset-x-0 top-0"
  document.body.append(root)
  const player = new SpeechPlayer(
    { voice: DEFAULT_VOICE, byLanguage: {}, language: "en", skips: NO_SKIPS },
    "auto",
    startRecording
  )
  createRoot(root).render(
    <StrictMode>
      <CSPProvider disableStyleElements>
        <TooltipProvider>
          <Listening player={player} start={start} main={main} />
        </TooltipProvider>
      </CSPProvider>
    </StrictMode>
  )
}
