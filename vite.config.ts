import { execFileSync } from "node:child_process"

import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

import { isolation, policy } from "./tools/headers.ts"
import { fonts } from "./tools/fonts.ts"
import { licenses } from "./tools/licenses.ts"
import { ortMemory } from "./tools/ort-memory.ts"
import { pages } from "./tools/pages.ts"
import { pdfjs } from "./tools/pdfjs.ts"

// The source code of the commit being built, which the app and licenses.txt
// link to, as the GPL asks of a build that is handed out.
const commit = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim()
const source = `https://github.com/chemerysov/reader.chemerysov.dev/tree/${commit}`
const notices = licenses({ source })

export default defineConfig({
  plugins: [pages(), react(), tailwindcss(), fonts(), pdfjs(), notices.page],
  define: {
    "import.meta.env.VITE_SOURCE_URL": JSON.stringify(source),
  },
  // The @/ imports, as the tsconfig's paths define them.
  resolve: {
    tsconfigPaths: true,
  },
  // The development server runs inline code, so only the built app is served
  // with the content policy.
  server: {
    port: 8011,
    strictPort: true,
    headers: isolation,
    // The iOS app's folder holds Swift's builds, which are not the page's.
    watch: { ignored: ["**/ios/**"] },
  },
  preview: {
    port: 8011,
    strictPort: true,
    headers: { ...isolation, ...policy },
  },
  build: {
    // Browsers back to March 2022, the first with cascade layers. An older one
    // drops a color or a width range it does not know, which breaks the page.
    cssTarget: ["chrome99", "edge99", "firefox97", "safari15.4", "ios15.4"],
    // The app is one bundle of about 230 kB compressed, loaded once.
    chunkSizeWarningLimit: 800,
    // The landing page, the guide and the legal page, each complete as HTML,
    // and the app.
    rolldownOptions: {
      input: [
        "./index.html",
        "./app/index.html",
        "./voices/index.html",
        "./legal/index.html",
        "./404.html",
      ],
    },
  },
  worker: {
    format: "es",
    plugins: () => [ortMemory(), notices.worker],
  },
})
