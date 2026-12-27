// Completes the site's HTML files. In each, <!--head--> becomes what every
// page's head holds, with the link preview written from the page's own title
// and description; and in a page outside the app, <!--page:name--> becomes
// what `src/site/render.tsx` renders for that name, so that the page needs no
// script to be read.
import { readFile } from "node:fs/promises"
import type { IncomingMessage } from "node:http"

import { type Connect, type Plugin, runnerImport } from "vite"

import { narrated } from "./narration.ts"

const ORIGIN = "https://reader.chemerysov.dev"
const PAGE = /<!--page:([a-z-]+)-->/

// The scripts come first: one asks again for a file that failed to arrive,
// the other sets the theme before anything is drawn.
const HEAD = `<meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <script src="/recover.js"></script>
    <script src="/theme.js"></script>
    <link rel="preload" href="/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/src/index.css" />
    <link rel="icon" href="/favicon.ico" sizes="32x32" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />`

const attribute = (html: string, pattern: RegExp) => pattern.exec(html)?.[1]

// A page without an address of its own, such as the 404, has no preview.
function preview(html: string): string {
  const address = attribute(html, /<link\s+rel="canonical"\s+href="([^"]*)"/)
  if (address === undefined) {
    return ""
  }
  const title = attribute(html, /<title>([^<]*)<\/title>/)
  // The formatter breaks a long tag over several lines.
  const description = attribute(
    html,
    /<meta\s+name="description"\s+content="([^"]*)"/
  )
  if (title === undefined || description === undefined) {
    throw new Error(`${address} has no title or description for its preview.`)
  }
  return `
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${address}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:image" content="${ORIGIN}/og-image.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Reader reading a text aloud, the sentence and the word being heard lit up." />
    <meta name="twitter:card" content="summary_large_image" />`
}

type Renderer = { render: (name: string) => string }

// The recording of the landing page reads the text it was made from, so a
// build with another text stops here. `tools/narrate.mjs`, which makes the
// recording, builds with the check off.
async function checkRecording(page: string) {
  if (process.env["READER_NARRATING"] !== undefined) {
    return
  }
  const recording: unknown = JSON.parse(
    await readFile("src/site/narration.json", "utf8")
  )
  const pieces =
    typeof recording === "object" && recording !== null && "pieces" in recording
      ? recording.pieces
      : null
  if (JSON.stringify(narrated(page)) !== JSON.stringify(pieces)) {
    throw new Error(
      "The landing page's text is no longer what its recording reads. Run node tools/narrate.mjs."
    )
  }
}

// The app has addresses of its own under /app/, all served by its one page.
const toApp: Connect.NextHandleFunction = (
  request: IncomingMessage,
  _,
  next
) => {
  const path = request.url?.split("?")[0] ?? ""
  if (path.startsWith("/app/") && !/\.[a-z0-9]+$/i.test(path)) {
    request.url = "/app/"
  }
  next()
}

export function pages(): Plugin {
  let building = false
  return {
    name: "reader:pages",
    configResolved(config) {
      building = config.command === "build"
    },
    configureServer(server) {
      server.middlewares.use(toApp)
    },
    configurePreviewServer(server) {
      server.middlewares.use(toApp)
    },
    transformIndexHtml: {
      order: "pre",
      async handler(html) {
        const filled = html.replace("<!--head-->", HEAD + preview(html))
        const name = PAGE.exec(filled)?.[1]
        if (name === undefined) {
          return filled
        }
        // Loaded anew each time, so that the development server shows a
        // page as its source now stands.
        const { module } = await runnerImport<Renderer>(
          "/src/site/render.tsx",
          { configFile: false, resolve: { tsconfigPaths: true } }
        )
        const page = module.render(name)
        if (building && name === "landing") {
          await checkRecording(page)
        }
        return filled.replace(PAGE, () => page)
      },
    },
  }
}
