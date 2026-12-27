// Fontsource shows text in a stand-in typeface until its own arrives, and the
// page then changes shape under the reader. Text waits for its typeface
// instead, up to the three seconds a browser allows.
import type { Plugin } from "vite"

export function fonts(): Plugin {
  return {
    name: "reader:fonts",
    enforce: "pre",
    transform: {
      filter: { id: /\.css$/ },
      handler: (code) => ({
        code: code.replaceAll(/font-display:\s*swap/g, "font-display: block"),
        map: null,
      }),
    },
  }
}
