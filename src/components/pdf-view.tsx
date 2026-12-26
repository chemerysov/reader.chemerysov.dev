import {
  type ComponentProps,
  memo,
  type Ref,
  type RefObject,
  type UIEvent,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import { type Selected, usePdfSelection } from "@/components/pdf-selection"
import { type ReadingHandle, ReadingLayer } from "@/components/reading-layer"
import { handheld } from "@/lib/device"
import { partedText, type ReadText } from "@/lib/read-text"
import {
  hashOf,
  isForHere,
  leap,
  pageAsked,
  type Spot,
  spotVisited,
} from "@/lib/router"
import { sorted } from "@/lib/sorted"
import type { PdfDocument } from "@/pdf/document"
import type { PageLink } from "@/pdf/engine"
import { printedOf } from "@/pdf/printed"
import type { PageText, Placed } from "@/pdf/text"
import { baseOf, pageOf } from "@/pdf/types"
import type { SpeechPlayer } from "@/speech/speech-player"

type PdfViewProps = Omit<
  ComponentProps<typeof ReadingLayer>,
  "view" | "text" | "runsOf" | "onPage" | "locate" | "handle" | "player"
> & {
  player: SpeechPlayer
  doc: PdfDocument
  /** How wide a page is drawn, as a share of the width that fits the view. */
  zoom: number
  /** The place in the document the view opens at. */
  opensAt: number
  ref: RefObject<HTMLDivElement | null>
  handle: Ref<PdfHandle>
  onScroll: (event: UIEvent<HTMLElement>) => void
  /** The page in the middle of the view changed. */
  onPage: (page: number) => void
}

export type PdfHandle = ReadingHandle & {
  /** Brings a page to the top of the view. */
  goTo: (page: number) => void
}

// A page fitted to the view is no wider than this, in pixels, so that a
// wide window does not blow its print up.
const WIDEST = 920
// The space around the pages.
const MARGIN = 16
// The most pixels a page is drawn with: a phone ends a page that holds more.
const MOST_PIXELS = handheld ? 5e6 : 12e6

let measuring: CanvasRenderingContext2D | null | undefined

/** How wide a word is in the font of the words laid over a page, at 100px. */
function widthOf(text: string): number {
  if (measuring === undefined) {
    measuring = document.createElement("canvas").getContext("2d")
    if (measuring !== null) {
      measuring.font = "100px sans-serif"
    }
  }
  return measuring?.measureText(text).width ?? text.length * 50
}

/** The words of a block of a page, found once for each page's text. */
const byBlock = new WeakMap<PageText, Map<number, Placed[]>>()

function blocksOf(text: PageText): Map<number, Placed[]> {
  let blocks = byBlock.get(text)
  if (blocks === undefined) {
    blocks = new Map()
    for (const place of text.places) {
      const words = blocks.get(place.block)
      if (words === undefined) {
        blocks.set(place.block, [place])
      } else {
        words.push(place)
      }
    }
    byBlock.set(text, blocks)
  }
  return blocks
}

/**
 * The word of a page at a point of it, or beside it by no more than the space
 * between two words or two lines.
 */
function wordAt(text: PageText, x: number, y: number): Placed | null {
  let nearest: Placed | null = null
  let least = Infinity
  for (const words of blocksOf(text).values()) {
    let left = Infinity
    let top = Infinity
    let right = -Infinity
    let bottom = -Infinity
    for (const { word } of words) {
      left = Math.min(left, word.x)
      top = Math.min(top, word.y)
      right = Math.max(right, word.x + word.w)
      bottom = Math.max(bottom, word.y + word.h)
    }
    if (x < left - 4 || x > right + 4 || y < top - 4 || y > bottom + 4) {
      continue
    }
    for (const place of words) {
      const { word } = place
      const dx = Math.max(word.x - x, 0, x - (word.x + word.w))
      const dy = Math.max(word.y - y, 0, y - (word.y + word.h))
      if (dx > word.size / 2 || dy > word.size) {
        continue
      }
      // The line under the point before the word nearest to it.
      const distance = dx + dy * 4
      if (distance < least) {
        least = distance
        nearest = place
      }
    }
  }
  return nearest
}

/** The link of a page a word is in, if it is in one. */
const linkOf = (
  links: readonly PageLink[],
  { x, y, w, h }: Placed["word"]
): PageLink | null =>
  links.find(({ boxes }) =>
    boxes.some(
      (box) =>
        x + w / 2 >= box.x - 1 &&
        x + w / 2 <= box.x + box.w + 1 &&
        y + h / 2 >= box.y - 1 &&
        y + h / 2 <= box.y + box.h + 1
    )
  ) ?? null

/** An element of the page that a link is pressed on. */
function anchorOf(link: PageLink): HTMLAnchorElement {
  const anchor = document.createElement("a")
  if (link.url === undefined) {
    // Followed here by a plain click, and by the browser in a new tab.
    anchor.href = hashOf(link.to.page)
    anchor.dataset["to"] = `${link.to.page}:${link.to.top}`
  } else {
    anchor.href = link.url
    anchor.target = "_blank"
    anchor.rel = "noreferrer"
  }
  // Its words are selected by dragging, as the others are.
  anchor.draggable = false
  return anchor
}

/** Brings a page to the top of a view, or a share of the way down it. */
function scrollToPage(
  view: HTMLElement | null,
  target: HTMLElement | null | undefined,
  share = 0
) {
  if (view !== null && target != null) {
    view.scrollTop = target.offsetTop - MARGIN / 2 + share * target.offsetHeight
  }
}

/**
 * A PDF as its pages, drawn as they are, each with its words laid over it
 * unseen where they are printed, so that the reading, a click and a selection
 * find them as in any text. Only the pages near the view are drawn.
 */
export function PdfView({
  doc,
  zoom,
  opensAt,
  ref,
  handle,
  onScroll,
  onPage,
  ...layer
}: PdfViewProps) {
  const version = useSyncExternalStore(doc.subscribe, doc.getSnapshot)
  const { sizes } = doc
  const count = sizes.length
  const [width, setWidth] = useState(0)
  const [near, setNear] = useState<ReadonlySet<number>>(new Set())
  // Raised when a page's words are laid over it, so that they are found.
  const [laid, setLaid] = useState(0)
  const pages = useRef<(HTMLDivElement | null)[]>([])
  const reading = useRef<ReadingHandle>(null)
  const { player, shown } = layer

  const { selected, reach } = usePdfSelection(ref, shown, widthOf)

  // How wide the view is.
  useLayoutEffect(() => {
    const view = ref.current
    if (view === null) {
      return undefined
    }
    const measure = () => setWidth(view.clientWidth)
    const observer = new ResizeObserver(measure)
    observer.observe(view)
    return () => observer.disconnect()
  }, [ref])

  const pageWidth = Math.max(160, Math.min(width - MARGIN * 2, WIDEST)) * zoom

  // The pages within a screen of the view are drawn.
  useEffect(() => {
    const view = ref.current
    if (view === null || !shown) {
      return undefined
    }
    const inSight = new Set<number>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const page = Number(entry.target.getAttribute("data-page"))
          if (entry.isIntersecting) {
            inSight.add(page)
          } else {
            inSight.delete(page)
          }
        }
        setNear(new Set(inSight))
      },
      { root: view, rootMargin: "100% 0px" }
    )
    for (let page = 0; page < count; page++) {
      const element = pages.current[page]
      if (element != null) {
        observer.observe(element)
      }
    }
    return () => observer.disconnect()
  }, [ref, shown, count])

  // Those pages are made into text, the ones in the view first.
  useEffect(() => {
    const view = ref.current
    if (view === null) {
      return
    }
    const middle = view.getBoundingClientRect().top + view.clientHeight / 2
    const distance = (page: number) => {
      const box = pages.current[page]?.getBoundingClientRect()
      return box === undefined
        ? Infinity
        : Math.abs((box.top + box.bottom) / 2 - middle)
    }
    doc.wants(sorted(near, (a, b) => distance(a) - distance(b)))
  }, [doc, near, ref])

  const goTo = (page: number, share = 0) =>
    scrollToPage(
      ref.current,
      pages.current[Math.max(0, Math.min(page, doc.pages - 1))],
      share
    )

  // The view opens at the page last read. The same part of the same page
  // then stays at its top when the pages change size.
  const top = useRef({ page: 0, share: 0 })
  const opened = useRef<PdfDocument | null>(null)
  useLayoutEffect(() => {
    if (width > 0 && opened.current !== doc) {
      opened.current = doc
      const page = Math.min(pageAsked() ?? pageOf(opensAt), doc.pages - 1)
      top.current = { page, share: 0 }
      scrollToPage(ref.current, pages.current[page])
    }
  }, [doc, opensAt, width, ref])

  const sized = useRef(pageWidth)
  useLayoutEffect(() => {
    if (sized.current !== pageWidth && sized.current > 0) {
      scrollToPage(
        ref.current,
        pages.current[top.current.page],
        top.current.share
      )
    }
    sized.current = pageWidth
  }, [pageWidth, ref])

  // The page at the top of the view is noted, for when the pages change
  // size, and the page in its middle is told to whoever shows its number.
  const shownPage = useRef(-1)
  const noteScroll = (among: ReadonlySet<number>) => {
    const view = ref.current
    if (view === null) {
      return
    }
    const box = view.getBoundingClientRect()
    const line = box.top + MARGIN
    const middle = box.top + view.clientHeight / 2
    for (const page of among) {
      const at = pages.current[page]?.getBoundingClientRect()
      if (at === undefined) {
        continue
      }
      if (at.top <= line && at.bottom > line) {
        top.current = { page, share: (line - at.top) / at.height }
      }
      if (
        at.top - MARGIN <= middle &&
        at.bottom + MARGIN > middle &&
        page !== shownPage.current
      ) {
        shownPage.current = page
        onPage(page)
      }
    }
  }
  const noteNow = useEffectEvent(noteScroll)
  useEffect(() => {
    noteNow(near)
  }, [near])

  // The page being read is drawn before the reading is looked for on it.
  const showPageRead = () => {
    const place = player.place()
    const page = place === null ? null : pageOf(place)
    if (page !== null && !near.has(page)) {
      goTo(page)
    }
  }
  const follow = useEffectEvent(() => {
    if (layer.following && layer.reading) {
      showPageRead()
    }
  })
  useEffect(() => {
    let page = -1
    return player.subscribe(() => {
      const place = player.place()
      const now = place === null ? -1 : pageOf(place)
      if (now !== page) {
        page = now
        if (now !== -1) {
          follow()
        }
      }
    })
  }, [player])

  useImperativeHandle(handle, () => ({
    goTo: (page) => goTo(page),
    showReading() {
      showPageRead()
      // Once the page is drawn and its words are found.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => reading.current?.showReading())
      )
    },
  }))

  /** What is at the top of the view, exactly. */
  const spot = (): Spot => {
    const { page } = top.current
    const element = pages.current[page]
    const { scrollTop = 0 } = ref.current ?? {}
    return element == null
      ? { page, share: 0 }
      : {
          page,
          share:
            (scrollTop - element.offsetTop + MARGIN / 2) / element.offsetHeight,
        }
  }

  const visitSpot = ({ page, share }: Spot) => {
    // The reading goes on where it is; the view no longer follows it.
    if (layer.reading) {
      layer.onScrollAway()
    }
    goTo(page, share)
    // Not on a link that goes out of sight, which would take the keys.
    ref.current?.focus({ preventScroll: true })
  }

  // A link to a place of the document goes there, and the browser's Back
  // returns; a selection that ends on a link is no press of it.
  const press = useEffectEvent((event: MouseEvent) => {
    const link =
      event.target instanceof Element
        ? event.target.closest<HTMLAnchorElement>(".pdf-words > a")
        : null
    if (link === null) {
      return
    }
    if (event.detail > 0 && window.getSelection()?.isCollapsed === false) {
      event.preventDefault()
      return
    }
    const { to } = link.dataset
    if (to === undefined || !isForHere(event)) {
      return
    }
    event.preventDefault()
    const [page = 0, down = 0] = to.split(":").map(Number)
    const height = sizes[page]?.height ?? 1
    // A page that is seen whole is shown from its top.
    const whole =
      (pages.current[page]?.offsetHeight ?? 0) <=
      (ref.current?.clientHeight ?? 0)
    const target = { page, share: whole ? 0 : down / height }
    const from = Number(
      link.closest<HTMLElement>("[data-page]")?.dataset["page"]
    )
    leap({ ...spot(), link: from }, target)
    visitSpot(target)
  })
  const returned = useEffectEvent(() => {
    const visited = spotVisited()
    if (shown && visited !== null) {
      visitSpot(visited)
    }
  })
  useEffect(() => {
    const listening = new AbortController()
    const { signal } = listening
    ref.current?.addEventListener("click", press, { signal })
    window.addEventListener("popstate", returned, { signal })
    return () => listening.abort()
  }, [ref])

  const text = useMemo<ReadText>(
    () => partedText(doc.end, (page) => doc.text(page)?.spoken),
    // Made anew when a page's words are laid over it or its text changes,
    // which is when they are to be found again.
    // oxlint-disable-next-line react/memo-dependencies, react-hooks/exhaustive-deps
    [doc, laid, version]
  )

  const locate = (x: number, y: number): number | null => {
    const element = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-page]")
    if (element == null) {
      return null
    }
    const page = Number(element.dataset["page"])
    const pageText = doc.text(page)
    const size = sizes[page]
    if (pageText === null || size === undefined) {
      return null
    }
    const box = element.getBoundingClientRect()
    const scale = box.width / size.width
    const found = wordAt(
      pageText,
      (x - box.left) / scale,
      (y - box.top) / scale
    )
    return found === null ? null : baseOf(page) + found.at
  }

  return (
    <>
      <div
        ref={ref}
        hidden={!shown}
        // Focusable, so that the keyboard can scroll it.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A scrolling region is reached by the keyboard.
        tabIndex={0}
        aria-label="Document"
        aria-description="Click a sentence to read from it, or select text to read just that."
        onScroll={(event) => {
          noteScroll(near)
          onScroll(event)
        }}
        className="size-full overflow-auto bg-muted/50 outline-none"
      >
        <div className="mx-auto flex min-w-fit flex-col items-center gap-3 px-4 pt-4 pb-40">
          {sizes.map((size, page) => (
            <Page
              // oxlint-disable-next-line react/no-array-index-key -- A page is its number.
              key={page}
              doc={doc}
              page={page}
              width={pageWidth}
              height={(pageWidth * size.height) / size.width}
              scale={pageWidth / size.width}
              near={near.has(page)}
              text={
                near.has(page) ||
                (reach !== null && page >= reach.from && page <= reach.to)
                  ? doc.text(page)
                  : null
              }
              selected={selected}
              onLaid={() => setLaid((times) => times + 1)}
              register={(element) => {
                pages.current[page] = element
              }}
            />
          ))}
        </div>
      </div>
      <ReadingLayer
        view={ref}
        text={text}
        locate={locate}
        handle={reading}
        {...layer}
      />
    </>
  )
}

type PageProps = {
  doc: PdfDocument
  page: number
  width: number
  height: number
  /** Pixels to each of the page's own units. */
  scale: number
  near: boolean
  text: PageText | null
  selected: Selected
  onLaid: () => void
  register: (element: HTMLDivElement | null) => void
}

const Page = memo(
  function Page({
    doc,
    page,
    width,
    height,
    scale,
    near,
    text,
    selected,
    onLaid,
    register,
  }: PageProps) {
    const picture = useRef<HTMLDivElement>(null)
    const words = useRef<HTMLDivElement>(null)
    const paint = useRef<HTMLDivElement>(null)

    // Found once for each page, when it first comes near.
    const [links, setLinks] = useState<readonly PageLink[]>([])
    useEffect(() => {
      let wanted = near
      if (near) {
        void doc.links(page).then((found) => {
          if (wanted && found.length > 0) {
            setLinks(found)
          }
        })
      }
      return () => {
        wanted = false
      }
    }, [doc, page, near])

    // The page is drawn afresh at each size, and takes the place of the one
    // before only when it is done, so that nothing flickers.
    useEffect(() => {
      const holder = picture.current
      if (!near || holder === null || width <= 0) {
        return undefined
      }
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        Math.sqrt(MOST_PIXELS / (width * height))
      )
      const canvas = document.createElement("canvas")
      canvas.className = "block size-full"
      const rendering = doc.pdf.render(page, canvas, scale * ratio)
      let current = true
      rendering.done.then(
        () => {
          if (current) {
            holder.replaceChildren(canvas)
          }
        },
        // A page that cannot be drawn stays blank.
        () => undefined
      )
      return () => {
        current = false
        rendering.cancel()
      }
    }, [doc, page, near, width, height, scale])

    // A page out of sight lets go of its picture, and PDF.js of what it
    // kept to draw it.
    useEffect(() => {
      const holder = picture.current
      if (!near && holder !== null && holder.childElementCount > 0) {
        holder.replaceChildren()
        doc.pdf.release(page)
      }
    }, [near, doc, page])

    const laid = useEffectEvent(onLaid)
    useLayoutEffect(() => {
      const layer = words.current
      if (layer === null || paint.current === null) {
        return
      }
      const base = baseOf(page)
      const blocks = doc.analysed(page)?.blocks
      const pieces =
        text === null || blocks === undefined ? [] : printedOf(blocks, text)
      const order = new Map<Node, number>()
      const spans: HTMLElement[] = []
      // The links with a word on them, of which the Tab key stops at one.
      const worded = new Set<PageLink>()
      const put = (
        content: string,
        x: number,
        y: number,
        w: number,
        h: number,
        link: PageLink | null
      ) => {
        const span =
          link === null ? document.createElement("span") : anchorOf(link)
        if (link !== null) {
          if (worded.has(link)) {
            span.tabIndex = -1
          }
          worded.add(link)
        }
        span.textContent = content
        const size = h * scale
        const natural = (widthOf(content) * size) / 100
        span.style.left = `${x * scale}px`
        span.style.top = `${y * scale}px`
        span.style.fontSize = `${size}px`
        span.style.transform = `scaleX(${natural > 0 ? (w * scale) / natural : 1})`
        spans.push(span)
        return span
      }
      const laidWords = pieces.map((piece, index) => {
        const { word, at, line, echo } = piece
        const link = echo ? null : linkOf(links, word)
        const span = put(word.text, word.x, word.y, word.w, word.h, link)
        order.set(span, index * 2)
        if (at !== null) {
          span.dataset["at"] = String(base + at)
        }
        if (echo) {
          span.dataset["echo"] = ""
        }
        // The space up to the next word of its line, so that a sentence is
        // lit up, and selected, as one stretch; and one of no width where the
        // line ends, so that its last word is not one with the next.
        const next = pieces[index + 1]
        const gap = next === undefined ? 0 : next.word.x - (word.x + word.w)
        const goesOn = next?.line === line && next.echo === echo
        if (!goesOn || (gap > 0.2 && gap < word.h * 6)) {
          const space = put(
            " ",
            word.x + word.w,
            word.y,
            goesOn ? gap : 0,
            word.h,
            goesOn && link !== null && linkOf(links, next.word) === link
              ? link
              : null
          )
          order.set(space, index * 2 + 1)
          if (echo) {
            space.dataset["echo"] = ""
          }
        }
        return { piece, span }
      })
      // The boxes the links lie in, under the words.
      const boxes = links.flatMap((link) =>
        near
          ? link.boxes.map((box, index) => {
              const anchor = anchorOf(link)
              anchor.style.left = `${box.x * scale}px`
              anchor.style.top = `${box.y * scale}px`
              anchor.style.width = `${box.w * scale}px`
              anchor.style.height = `${box.h * scale}px`
              if (worded.has(link) || index > 0) {
                anchor.tabIndex = -1
                anchor.setAttribute("aria-hidden", "true")
              } else {
                anchor.setAttribute(
                  "aria-label",
                  link.url ?? `Page ${link.to.page + 1}`
                )
              }
              return anchor
            })
          : []
      )
      layer.replaceChildren(...boxes, ...spans)
      selected.lay(page, {
        scale,
        words: laidWords,
        order,
        paint: paint.current,
      })
      laid()
    }, [text, scale, page, doc, selected, links, near])

    return (
      <div
        ref={register}
        data-page={page}
        className="relative shrink-0 cursor-default overflow-hidden bg-white shadow-sm ring-1 shadow-black/5 ring-black/8"
        style={{ width: `${width}px`, height: `${height}px` }}
      >
        <div ref={picture} className="absolute inset-0" aria-hidden="true" />
        <div
          ref={paint}
          className="pdf-selection absolute inset-0"
          aria-hidden="true"
        />
        <div ref={words} className="pdf-words absolute inset-0" />
      </div>
    )
  },
  (before, after) =>
    before.doc === after.doc &&
    before.page === after.page &&
    before.width === after.width &&
    before.height === after.height &&
    before.near === after.near &&
    before.text === after.text
)
