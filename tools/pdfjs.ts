// Puts the files PDF.js fetches while it reads a PDF beside the app, under
// /pdfjs/: the decoders some pictures need (WebAssembly), the fonts a file
// may leave out, the character maps of East Asian text and its colour
// profiles. They are copied from the package into the build, and served from
// the package by the development server.
import { cpSync, createReadStream, existsSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, extname, join, normalize } from "node:path"

import type { Plugin } from "vite"

const DIRS = ["cmaps", "iccs", "standard_fonts", "wasm"]
const PATH = "/pdfjs/"
const TYPES: Record<string, string> = {
  ".wasm": "application/wasm",
  ".js": "text/javascript",
}

export function pdfjs(): Plugin {
  const root = dirname(
    createRequire(import.meta.url).resolve("pdfjs-dist/package.json")
  )
  let out = "dist"
  return {
    name: "reader:pdfjs",
    configResolved(config) {
      out = config.build.outDir
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = decodeURIComponent(
          new URL(request.url ?? "/", "http://x").pathname
        )
        const file = normalize(join(root, path.slice(PATH.length)))
        if (
          !path.startsWith(PATH) ||
          !DIRS.some((dir) => file.startsWith(join(root, dir, "/"))) ||
          !existsSync(file) ||
          !statSync(file).isFile()
        ) {
          next()
          return
        }
        response.setHeader(
          "Content-Type",
          TYPES[extname(file)] ?? "application/octet-stream"
        )
        createReadStream(file).pipe(response)
      })
    },
    closeBundle() {
      // Only with the pages: the worker's own build passes here too.
      if (this.environment.name !== "client") {
        return
      }
      for (const dir of DIRS) {
        cpSync(join(root, dir), join(out, "pdfjs", dir), { recursive: true })
      }
    },
  }
}
