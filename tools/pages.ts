// Completes the site's HTML files. In each, <!--head--> becomes what every
// page's head holds, with the link preview written from the page's own title
// and description; and in a page outside the app, <!--page:name--> becomes
// what `src/site/render.tsx` renders for that name, so that the page needs no
// script to be read.
import type { IncomingMessage } from "node:http"

import { type Connect, type Plugin, runnerImport } from "vite"

const ORIGIN = "https://reader.chemerysov.dev"
const PAGE = /<!--page:([a-z-]+)-->/

// The scripts come first: one asks again for a file that failed to arrive,
// the other sets the theme before anything is drawn.
const HEAD = `<meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <script src="/recover.js"></script>
    <script src="/theme.js"></script>
    <link rel="stylesheet" href="/src/index.css" />
    <link rel="icon" href="/favicon.ico" sizes="32x32" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />`

const attribute = (html: string, pattern: RegExp) => pattern.exec(html)?.[1]

function preview(html: string): string {
  const title = attribute(html, /<title>([^<]*)<\/title>/)
  const description = attribute(
    html,
    /<meta name="description" content="([^"]*)"/
  )
  const address = attribute(html, /<link rel="canonical" href="([^"]*)"/)
  if (
    title === undefined ||
    description === undefined ||
    address === undefined
  ) {
    return ""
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
  return {
    name: "reader:pages",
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
        return filled.replace(PAGE, () => module.render(name))
      },
    },
  }
}
