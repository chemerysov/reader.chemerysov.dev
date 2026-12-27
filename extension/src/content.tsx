// What the extension puts in a page to read it aloud: a frame of its own
// with Reader's bar in it, and the reading's highlights over the page's own
// text. It is put there on the first press of the toolbar button, and
// leaves nothing in the page once a reading is over.

import { CSPProvider } from "@base-ui/react/csp-provider"
import { createRoot, type Root } from "react-dom/client"

import { PortalContainer } from "@/components/portal"
import { TooltipProvider } from "@/components/ui/tooltip"
import { plainText } from "@/lib/read-text"
import { boundaryOffset } from "@/lib/runs"
import type { Span } from "@/lib/segments"

import styles from "./reader.css?inline"
import interFile from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?inline"
import { PageReading } from "./page-reading"
import { covered, firstInSight, type PageText, readPage } from "./page-text"
import { settingsFrom } from "./page-settings"
import type { ToPage } from "./protocol"
import { RemotePlayer } from "./remote-player"
import { forShadow } from "./shadow-css"

// The sentence under the pointer, the sentence being read and the word in
// it, in Reader's accent: thin behind dark letters, and solid behind light
// ones, dark enough for them to be read on (the page's letters keep their own
// colour, which the word's do not in `src/index.css`). What tells the two
// apart is the lightness of the letters.
const LIGHT = "clamp(0, (l - 0.55) * 20, 1)"
const HIGHLIGHTS = `
::highlight(reader-hover) {
  background-color: color-mix(in oklab, currentColor 9%, transparent);
}
::highlight(reader-sentence) {
  background-color: oklch(0.55 0.16 277 / 12%);
  background-color: oklch(from currentColor calc(0.55 - 0.18 * ${LIGHT}) calc(0.16 - 0.07 * ${LIGHT}) 280 / calc(0.12 + 0.88 * ${LIGHT}));
}
::highlight(reader-word) {
  background-color: oklch(0.55 0.16 277 / 30%);
  background-color: oklch(from currentColor 0.54 calc(0.16 + 0.03 * ${LIGHT}) 280 / calc(0.28 + 0.72 * ${LIGHT}));
}`

const HOST = "reader-extension"

const sheet = new CSSStyleSheet()
sheet.replaceSync(forShadow(styles))
const highlights = new CSSStyleSheet()
highlights.replaceSync(HIGHLIGHTS)

// Inter, which a stylesheet inside the frame cannot declare: given to the
// page as data, so that nothing is fetched and no content policy is asked.
let font: FontFace | null = null
function inter(): FontFace {
  if (font === null) {
    const data = atob(interFile.slice(interFile.indexOf(",") + 1))
    const bytes = new Uint8Array(data.length)
    for (let i = 0; i < data.length; i++) {
      bytes[i] = data.charCodeAt(i)
    }
    font = new FontFace("Inter Variable", bytes.buffer, {
      weight: "100 900",
      style: "normal",
    })
    void font.load().catch(() => undefined)
  }
  return font
}

/**
 * Whether the page sets light letters on a dark ground, told by the colour
 * of its text, which a canvas turns into its red, green and blue.
 */
function isDark(element: Element): boolean {
  const canvas = document.createElement("canvas")
  canvas.width = 1
  canvas.height = 1
  const context = canvas.getContext("2d")
  if (context === null) {
    return false
  }
  context.fillStyle = getComputedStyle(element).color
  context.fillRect(0, 0, 1, 1)
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 140
}

let player: RemotePlayer | null = null
// The frame on the page while it is read, and what takes it away again.
let shown: {
  host: HTMLElement
  frame: HTMLElement
  root: Root
  /** Where what floats over the bar is put. */
  floats: HTMLElement
  unfollow: () => void
} | null = null
// The page being read is a dark one.
let night = false
let readings = 0
// A reading that was asked for and has not begun yet.
let asked: symbol | null = null
// The extension was updated or removed under the page.
let gone = false

function themed() {
  if (shown === null) {
    return
  }
  const theme = player?.settings().theme ?? "system"
  // Left to itself, the bar is as the page is.
  const name =
    theme === "dark" || (theme === "system" && night) ? "dark" : "light"
  shown.frame.dataset["theme"] = name
  shown.host.dataset["theme"] = name
}

/** Ends the reading and takes everything of the extension off the page. */
function close() {
  if (shown === null) {
    return
  }
  player?.stop()
  shown.unfollow()
  shown.root.unmount()
  shown.host.remove()
  shown = null
  document.fonts.delete(inter())
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
    (each) => each !== highlights
  )
}

function open(reader: RemotePlayer): NonNullable<typeof shown> {
  if (shown !== null) {
    return shown
  }
  // Left by this extension before it was updated.
  document.querySelector(HOST)?.remove()
  const host = document.createElement(HOST)
  // Nothing of the page's styles reaches into the frame. It lies over the
  // page from the document's top left corner, and has no size of its own.
  host.style.cssText =
    "all: initial; position: absolute; top: 0; left: 0; width: 100%; z-index: 2147483647;"
  const shadow = host.attachShadow({ mode: "open" })
  shadow.adoptedStyleSheets = [sheet]
  const frame = document.createElement("div")
  frame.className =
    "absolute inset-x-0 top-0 font-sans text-base leading-normal text-foreground antialiased"
  const app = document.createElement("div")
  const floats = document.createElement("div")
  frame.append(app, floats)
  shadow.append(frame)
  document.documentElement.append(host)
  document.fonts.add(inter())
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, highlights]
  shown = {
    host,
    frame,
    root: createRoot(app),
    floats,
    // The theme may be changed in the settings while the page is read.
    unfollow: reader.subscribe(themed),
  }
  return shown
}

/** What is selected of the page's text, as a stretch of what is read. */
function selected(page: PageText): Span | null {
  const selection = getSelection()
  if (
    selection === null ||
    selection.rangeCount === 0 ||
    selection.isCollapsed
  ) {
    return null
  }
  const range = selection.getRangeAt(0)
  if (!range.intersectsNode(page.root)) {
    return null
  }
  const end = page.spoken.length
  return plainText(page.spoken).wholeWords(
    boundaryOffset(page.runs, range.startContainer, range.startOffset, end),
    boundaryOffset(page.runs, range.endContainer, range.endOffset, end)
  )
}

/** Reads the page: what is selected of it, or else from what is in sight. */
async function begin() {
  player ??= new RemotePlayer(() => {
    gone = true
    close()
  })
  settingsFrom(player)
  const reader = player
  // What is read of the page depends on the settings.
  const mine = Symbol("reading")
  asked = mine
  await reader.settled()
  if (asked !== mine || gone) {
    return
  }
  asked = null
  const read = readPage(reader.settings())
  night = isDark(read.article)
  const { root, floats } = open(reader)
  themed()
  const page = read.runs.length === 0 ? null : read
  const issue =
    page !== null
      ? null
      : document.contentType === "application/pdf"
        ? "Reader's website reads PDFs"
        : "No text to read on this page"
  root.render(
    <CSPProvider disableStyleElements>
      <PortalContainer value={floats}>
        <TooltipProvider>
          <PageReading
            key={++readings}
            player={reader}
            page={page}
            issue={issue}
            onClose={close}
          />
        </TooltipProvider>
      </PortalContainer>
    </CSPProvider>
  )
  if (page !== null) {
    reader.read(
      page.spoken,
      selected(page) ?? {
        start: firstInSight(page, covered()),
        end: page.spoken.length,
      }
    )
  }
}

chrome.runtime.onMessage.addListener((message: ToPage, _sender, respond) => {
  if (message.type !== "press" || gone) {
    return
  }
  // The button starts a reading, and ends the one under way.
  if (message.what === "action" && asked !== null) {
    asked = null
  } else if (message.what === "action" && shown !== null) {
    close()
  } else {
    void begin()
  }
  respond(true)
})

// A page left is not read on: one kept by the browser to come back to would
// otherwise show a reading that is over.
// Its connection to the player is closed by Chrome in any case, without a
// word to the page until it is back.
addEventListener("pagehide", () => {
  asked = null
  close()
  player?.close()
})

// A site that changes its page without loading another has a new text.
const address = () => location.origin + location.pathname + location.search
let at = address()
if ("navigation" in window) {
  const navigation = window.navigation as EventTarget
  navigation.addEventListener("navigatesuccess", () => {
    if (address() !== at) {
      at = address()
      close()
    }
  })
}
