import { CSPProvider } from "@base-ui/react/csp-provider"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { App } from "./app"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* The content policy refuses styles written into the page, so Base UI
        writes none; its one rule is in index.css. */}
    <CSPProvider disableStyleElements>
      <App />
    </CSPProvider>
  </StrictMode>
)
