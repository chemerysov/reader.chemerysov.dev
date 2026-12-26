import "./reader.css"

import { CSPProvider } from "@base-ui/react/csp-provider"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { TooltipProvider } from "@/components/ui/tooltip"

import { OptionsPage } from "./options-page"
import { RemotePlayer } from "./remote-player"

const player = new RemotePlayer()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* The content policy refuses styles written into the page, so Base UI
        writes none; its one rule is in index.css. */}
    <CSPProvider disableStyleElements>
      <TooltipProvider>
        <OptionsPage player={player} />
      </TooltipProvider>
    </CSPProvider>
  </StrictMode>
)
