// Builds the browser extension into ./extension/dist/, in two runs, since a
// script put into a page is one file with no imports:
//   vite build -c extension/vite.config.ts                  its own pages
//   vite build -c extension/vite.config.ts --mode content   that script
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type UserConfig } from "vite"

import { licenses } from "../tools/licenses.ts"
import { assets } from "./tools/assets.ts"

const root = fileURLToPath(new URL("../", import.meta.url))
const here = fileURLToPath(new URL("./", import.meta.url))
const out = fileURLToPath(new URL("./dist/", import.meta.url))

const commit = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim()
const source = `https://github.com/chemerysov/reader.chemerysov.dev/tree/${commit}`

const sources = fileURLToPath(new URL("../src", import.meta.url))
const shared: UserConfig = {
  root: here,
  publicDir: false,
  define: {
    "import.meta.env.VITE_SOURCE_URL": JSON.stringify(source),
  },
  resolve: {
    alias: { "@": sources },
  },
}

// The extension asks for Chrome 122 (`manifest.json`).
const target = "chrome122"

export default defineConfig(({ mode }) => {
  if (mode === "content") {
    return {
      ...shared,
      resolve: {
        alias: [
          // Another site's storage holds none of Reader's settings.
          {
            find: /^@\/lib\/settings$/,
            replacement: fileURLToPath(
              new URL("./src/page-settings.ts", import.meta.url)
            ),
          },
          { find: /^@(?=\/)/, replacement: sources },
        ],
      },
      plugins: [react(), tailwindcss()],
      build: {
        target,
        outDir: out,
        emptyOutDir: false,
        cssCodeSplit: false,
        rolldownOptions: {
          input: fileURLToPath(new URL("./src/content.tsx", import.meta.url)),
          output: {
            format: "iife",
            entryFileNames: "content.js",
          },
        },
      },
    }
  }
  // Not all of Reader: the licences kept for what only the site holds are
  // no mistake here.
  const notices = licenses({ source, whole: false, base: here })
  return {
    ...shared,
    plugins: [react(), tailwindcss(), notices.page, assets({ root, out })],
    build: {
      target,
      outDir: out,
      emptyOutDir: true,
      modulePreload: { polyfill: false },
      chunkSizeWarningLimit: 800,
      rolldownOptions: {
        input: {
          offscreen: fileURLToPath(
            new URL("./offscreen.html", import.meta.url)
          ),
          options: fileURLToPath(new URL("./options.html", import.meta.url)),
          background: fileURLToPath(
            new URL("./src/background.ts", import.meta.url)
          ),
        },
        output: {
          // The manifest names the background script.
          entryFileNames: (chunk) =>
            chunk.name === "background"
              ? "background.js"
              : "assets/[name]-[hash].js",
        },
      },
    },
    worker: {
      format: "es",
      plugins: () => [notices.worker],
    },
  }
})
