import { cn } from "cn"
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

import { type ReadingHandle, ReadingLayer } from "@/components/reading-layer"
import { handheld } from "@/lib/device"
import type { ReadText } from "@/lib/read-text"
import { sentenceAt, wholeWords } from "@/lib/segments"
import { sorted } from "@/lib/sorted"
import type { PdfDocument } from "@/pdf/document"
import type { PageText, Placed } from "@/pdf/text"
import { baseOf, pageOf } from "@/pdf/types"

type PdfViewProps = Omit<
  ComponentProps<typeof ReadingLayer>,
  "view" | "text" | "runsOf" | "onPage" | "locate" | "handle"
> & {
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

/** The word of a page nearest a point of it, within the block around it. */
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
      const page = Math.min(pageOf(opensAt), doc.pages - 1)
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

  const text = useMemo<ReadText>(() => {
    const shifted = (page: number, span: { start: number; end: number }) => ({
      start: span.start + baseOf(page),
      end: span.end + baseOf(page),
    })
    return {
      end: doc.end,
      sentenceAt(offset) {
        const page = pageOf(offset)
        const spoken = doc.text(page)?.spoken
        const found =
          spoken === undefined
            ? null
            : sentenceAt(spoken, offset - baseOf(page))
        return found === null ? null : shifted(page, found)
      },
      wholeWords(from, to) {
        const first = pageOf(from)
        // A selection that ends at the very top of a page ends on the one
        // before it.
        const last = pageOf(Math.max(from, to - 1))
        const start = doc.text(first)?.spoken
        const end = doc.text(last)?.spoken
        if (start === undefined || end === undefined) {
          return null
        }
        if (first === last) {
          const found = wholeWords(
            start,
            from - baseOf(first),
            to - baseOf(first)
          )
          return found === null ? null : shifted(first, found)
        }
        const opening = wholeWords(start, from - baseOf(first), start.length)
        const closing = wholeWords(end, 0, to - baseOf(last))
        return opening === null || closing === null
          ? null
          : {
              start: opening.start + baseOf(first),
              end: closing.end + baseOf(last),
            }
      },
    }
    // Made anew when a page's words are laid over it or its text changes,
    // which is when they are to be found again.
    // oxlint-disable-next-line react/memo-dependencies, react-hooks/exhaustive-deps
  }, [doc, laid, version])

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
              text={near.has(page) ? doc.text(page) : null}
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
    onLaid,
    register,
  }: PageProps) {
    const picture = useRef<HTMLDivElement>(null)
    const words = useRef<HTMLDivElement>(null)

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
      if (layer === null) {
        return
      }
      const base = baseOf(page)
      const places = text?.places ?? []
      const spans: HTMLSpanElement[] = []
      const put = (
        content: string,
        x: number,
        y: number,
        w: number,
        h: number
      ) => {
        const span = document.createElement("span")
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
      places.forEach(({ at, word, block }, index) => {
        put(word.text, word.x, word.y, word.w, word.h).dataset["at"] = String(
          base + at
        )
        // The space up to the next word of its line, so that a sentence is
        // lit up, and selected, as one stretch.
        const next = places[index + 1]
        const gap = next === undefined ? 0 : next.word.x - (word.x + word.w)
        if (
          next !== undefined &&
          next.block === block &&
          Math.abs(next.word.y - word.y) < word.h / 2 &&
          gap > 0.2 &&
          gap < word.h * 6
        ) {
          put(" ", word.x + word.w, word.y, gap, word.h)
        }
      })
      layer.replaceChildren(...spans)
      laid()
    }, [text, scale, page])

    return (
      <div
        ref={register}
        data-page={page}
        className={cn(
          "relative shrink-0 cursor-default overflow-hidden bg-white shadow-sm ring-1 shadow-black/5 ring-black/8",
          text !== null && "cursor-pointer"
        )}
        style={{ width: `${width}px`, height: `${height}px` }}
      >
        <div ref={picture} className="absolute inset-0" aria-hidden="true" />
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
