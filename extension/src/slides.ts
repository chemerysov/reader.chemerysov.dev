// Pages, or parts of them, that show one of several texts at a time where
// the others were, and pages that move sideways as they are scrolled down:
// which texts are slides, and bringing the one being read into sight with
// the page's own means.

import type { Slides } from "@/components/reading-layer"
import type { Span } from "@/lib/segments"
import { sorted } from "@/lib/sorted"

/** A slide, and where it is in what is read. */
export type Slide = Span & { element: HTMLElement }

// What pages and the common carousels call a slide, and the copies of slides
// that some set at both ends to go round.
const SLIDE = /^(?:.+[-_])?slide$|^carousel-item$|^fp-section$/i
const COPY = /(?:^|[-_])(?:cloned?|duplicate)$/i
const CAROUSEL =
  "[aria-roledescription='carousel' i], .carousel, .embla, .flickity-enabled, .glide, .slick-slider, .splide, .swiper, .swiper-container, .w-slider"

// What turns slides, never a link that leads elsewhere or a form's button.
const PRESSED =
  "button, [role='tab'], [role='button'], a[href^='#'], [class*='bullet'], [class*='button-next'], [class*='button-prev']"
const NEXT = /(?<![a-z])next(?![a-z])/i
const PREVIOUS = /(?<![a-z])prev(?:ious)?(?![a-z])/i

// The keys that turn slides, as a presenter's remote sends them first.
const KEYS = [
  { next: ["PageDown", 34], previous: ["PageUp", 33] },
  { next: ["ArrowRight", 39], previous: ["ArrowLeft", 37] },
  { next: ["ArrowDown", 40], previous: ["ArrowUp", 38] },
] as const

// In milliseconds: how long a page has to begin to turn once a button of its
// own is pressed, and where it may not listen at all; how long it has to end;
// and how often it is looked at.
const PRESSES = 900
const HEEDS = 400
const TURNS = 1800
const LOOKS = 50

const isNamed = (element: Element, name: RegExp) =>
  [...element.classList].some((each) => name.test(each))

/** A second copy of a slide, which is not read. */
export const isCopy = (element: Element) =>
  isNamed(element, SLIDE) && isNamed(element, COPY)

const isLike = (element: Element): element is HTMLElement =>
  element instanceof HTMLElement &&
  !isNamed(element, COPY) &&
  (/slide/i.test(element.getAttribute("aria-roledescription") ?? "") ||
    isNamed(element, SLIDE) ||
    element.matches(".reveal .slides section"))

/** Swiper moves its slides about to go round, and numbers them. */
const placeOf = ({ dataset }: HTMLElement) =>
  Number(dataset["swiperSlideIndex"] ?? 0)

/** The slides that stand together, in their order. */
const slidesOf = (deck: Element): HTMLElement[] =>
  sorted([...deck.children].filter(isLike), (a, b) => placeOf(a) - placeOf(b))

/** One of several slides, whether it is shown or not. */
export const isSlide = (element: HTMLElement): boolean =>
  isLike(element) &&
  element.parentElement !== null &&
  slidesOf(element.parentElement).length > 1

const hides = (overflow: string) => /hidden|clip/.test(overflow)

/** The page does not scroll. */
export const isLocked = () =>
  [document.documentElement, document.body].some((element) =>
    hides(getComputedStyle(element).overflowY)
  )

/** A slide the page shows now. */
export function isShown(slide: HTMLElement): boolean {
  if (
    slide.getAttribute("aria-hidden") === "true" ||
    !slide.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  ) {
    return false
  }
  const box = slide.getBoundingClientRect()
  const across = (box.left + box.right) / 2
  let left = 0
  let right = window.innerWidth
  for (
    let around = slide.parentElement;
    around !== null && around !== document.body;
    around = around.parentElement
  ) {
    if (getComputedStyle(around).overflowX !== "visible") {
      const edges = around.getBoundingClientRect()
      left = Math.max(left, edges.left)
      right = Math.min(right, edges.right)
    }
  }
  const down = (box.top + box.bottom) / 2
  return (
    across > left &&
    across < right &&
    // Where the page scrolls, that brings a slide lower down into sight.
    (!isLocked() || (down > 0 && down < window.innerHeight))
  )
}

/** The page is a set of slides, and does not scroll. */
export function isDeck(slides: Slide[]): boolean {
  return (
    isLocked() &&
    slides.some(({ element }) => {
      const box = element.parentElement?.getBoundingClientRect()
      return (
        box !== undefined &&
        box.width > window.innerWidth / 2 &&
        box.height > window.innerHeight / 3
      )
    })
  )
}

/** The page's controls that belong to a set of slides. */
function controlsOf(deck: Element, slides: HTMLElement[]): HTMLElement[] {
  const carousel = deck.closest(CAROUSEL)
  const ids = new Set(
    [carousel, deck, deck.parentElement, ...slides].flatMap((element) =>
      element === null || element.id === "" ? [] : [element.id]
    )
  )
  const scopes = [
    ...(carousel === null ? [] : [carousel]),
    ...[...document.querySelectorAll("[aria-controls]")].filter((element) =>
      (element.getAttribute("aria-controls") ?? "")
        .split(/\s+/)
        .some((id) => ids.has(id))
    ),
  ]
  const found = scopes.flatMap((scope) => [
    ...(scope.matches(PRESSED) ? [scope] : []),
    ...scope.querySelectorAll(PRESSED),
  ])
  return [...new Set(found)].filter(
    (element): element is HTMLElement =>
      element instanceof HTMLElement &&
      element.closest("form") === null &&
      !slides.some((slide) => slide.contains(element))
  )
}

/** A control for each slide, as a row of dots is. */
function pickersOf(
  controls: HTMLElement[],
  slides: HTMLElement[]
): HTMLElement[] | null {
  const own = slides.map(({ id }) =>
    controls.find(
      (control) => id !== "" && control.getAttribute("aria-controls") === id
    )
  )
  if (own.every((control) => control !== undefined)) {
    return own
  }
  for (const control of controls) {
    let row = control.parentElement
    for (let up = 0; up < 3 && row !== null; up++) {
      const parts = [...row.children].map((part) =>
        controls.filter((each) => part.contains(each))
      )
      if (
        parts.length === slides.length &&
        parts.every((part) => part.length === 1)
      ) {
        return parts.flat()
      }
      row = row.parentElement
    }
  }
  return null
}

const nameOf = (control: HTMLElement) =>
  `${control.className} ${control.getAttribute("aria-label") ?? ""} ${control.title} ${(control.textContent ?? "").trim().slice(0, 20)}`

/**
 * Turns to a slide, or by one that way. Returns how long that may take, or
 * null where it cannot.
 */
type Way = (to: number, by: 1 | -1) => number | null

/** Which of the ways each set of slides heeds, once that is known. */
const heeded = new WeakMap<Element, number>()

function press(control: HTMLElement | undefined): number | null {
  control?.click()
  return control === undefined ? null : PRESSES
}

function waysOf(deck: Element, slides: HTMLElement[]): Way[] {
  const controls = controlsOf(deck, slides)
  const pickers = pickersOf(controls, slides)
  return [
    (to) => press(pickers?.[to]),
    (_, by) =>
      press(
        controls.find((control) =>
          (by === 1 ? NEXT : PREVIOUS).test(nameOf(control))
        )
      ),
    ...KEYS.map(({ next, previous }): Way => (_, by) => {
      const [key, keyCode] = by === 1 ? next : previous
      for (const type of ["keydown", "keyup"]) {
        deck.dispatchEvent(
          new KeyboardEvent(type, {
            key,
            code: key,
            // What older pages tell a key by.
            keyCode,
            bubbles: true,
            cancelable: true,
            composed: true,
          })
        )
      }
      return HEEDS
    }),
    (_, by) => {
      deck.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: by * 120,
          bubbles: true,
          cancelable: true,
          composed: true,
        })
      )
      return HEEDS
    },
  ]
}

const wait = (time: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, time))

/** Where the slides are, and how the page marks them, as they turn. */
const stateOf = (slides: HTMLElement[]) =>
  slides
    .map((slide) => {
      const { left, top } = slide.getBoundingClientRect()
      return `${left} ${top} ${slide.className} ${slide.ariaHidden}`
    })
    .join()

/** Turns the page until it shows a slide, or no way of turning it is left. */
async function turn(
  slide: HTMLElement,
  /** Which way it is where none of those beside it is shown. */
  wayTo: () => 1 | -1,
  signal: AbortSignal
) {
  const deck = slide.parentElement
  if (deck === null) {
    return
  }
  const slides = slidesOf(deck)
  const to = slides.indexOf(slide)
  const ways = waysOf(deck, slides)
  let way = heeded.get(deck) ?? 0
  // No page is turned for ever, as one that goes round might be.
  let left = slides.length * 2 + ways.length
  while (way < ways.length && left > 0 && !isShown(slide)) {
    left--
    const at = slides.findIndex(isShown)
    const was = stateOf(slides)
    const by = at === -1 ? wayTo() : to > at ? 1 : -1
    const lasts = ways[way]?.(to, by) ?? null
    let turned = false
    if (lasts !== null) {
      const began = performance.now()
      let until = began + lasts
      do {
        // oxlint-disable-next-line no-await-in-loop -- One turn after another.
        await wait(LOOKS)
        if (signal.aborted) {
          return
        }
        const now = slides.findIndex(isShown)
        turned = now !== -1 && now !== at
        if (!turned && stateOf(slides) !== was) {
          until = began + TURNS
        }
      } while (!turned && performance.now() < until)
    }
    if (turned) {
      heeded.set(deck, way)
    } else {
      way++
    }
  }
}

type Pin = { element: HTMLElement; holder: HTMLElement; top: number }

/**
 * What holds a text in place while the page is scrolled past it, which draws
 * it along sideways: a screen that sticks in a much taller part of its own.
 */
function pinOf(node: Node): Pin | null {
  for (
    let element = node.parentElement;
    element !== null && element !== document.body;
    element = element.parentElement
  ) {
    const holder = element.parentElement
    if (holder === null) {
      return null
    }
    const { position, top } = getComputedStyle(element)
    if (
      (position === "sticky" || holder.classList.contains("pin-spacer")) &&
      element.offsetHeight > window.innerHeight / 2 &&
      holder.offsetHeight > element.offsetHeight + window.innerHeight / 2 &&
      [...holder.children].every(
        (each) =>
          each === element ||
          !(each instanceof HTMLElement) ||
          each.offsetHeight < 50
      )
    ) {
      return { element, holder, top: Number.parseFloat(top) || 0 }
    }
  }
  return null
}

/** Scrolls the page until what it draws along has the text in sight. */
async function draw(
  target: Range,
  { element, holder, top }: Pin,
  scroller: HTMLElement,
  signal: AbortSignal
) {
  const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "instant"
    : "smooth"
  const edgeOf = () => target.getBoundingClientRect().left
  // How far the page is scrolled for each pixel sideways.
  let rate = 1
  for (let left = 6; left > 0; left--) {
    const around = holder.getBoundingClientRect()
    const height = element.offsetHeight
    const first = around.top - top
    const last = Math.max(around.bottom - top - height, first)
    const from = edgeOf()
    const held = first <= 1 && last >= -1
    if (held && from >= 0 && from < window.innerWidth * 0.8) {
      return
    }
    const by = held
      ? Math.min(Math.max((from - window.innerWidth / 4) * rate, first), last)
      : first > 0
        ? first
        : last
    if (Math.abs(by) < 2) {
      return
    }
    scroller.scrollBy({ top: by, behavior })
    // Some pages go on moving for a while after the scroll.
    let was = Number.NaN
    let now = edgeOf()
    const until = performance.now() + TURNS
    do {
      was = now
      // oxlint-disable-next-line no-await-in-loop -- One move after another.
      await wait(LOOKS * 2)
      if (signal.aborted) {
        return
      }
      now = edgeOf()
    } while (Math.abs(now - was) > 0.5 && performance.now() < until)
    if (held && Math.abs(from - now) > 1) {
      rate = Math.abs(by / (from - now))
    }
  }
}

/** Keeps the slide being read in sight. */
export class Turning implements Slides {
  #slides: Slide[]
  #scroller: HTMLElement
  /** The page is slides and nothing else, and is never scrolled. */
  #still: boolean
  #now: { on: HTMLElement; over: boolean; stop: AbortController } | null = null

  constructor(slides: Slide[], scroller: HTMLElement) {
    this.#slides = slides
    this.#scroller = scroller
    this.#still = isDeck(slides)
  }

  #begin(on: HTMLElement, move: (signal: AbortSignal) => Promise<void>) {
    this.stop()
    const now = { on, over: false, stop: new AbortController() }
    this.#now = now
    void move(now.stop.signal).finally(() => {
      now.over = true
    })
  }

  show(target: Range): boolean {
    const { startContainer: node } = target
    // The innermost of slides within slides comes first.
    const slide = this.#slides.find(({ element }) => element.contains(node))
    if (slide !== undefined) {
      const { element } = slide
      if (isShown(element)) {
        // What could not be turned to before may be tried again.
        if (this.#now?.over === true) {
          this.#now = null
        }
      } else if (this.#now?.on !== element) {
        const wayTo = () => {
          const shown = this.#slides.find((each) => isShown(each.element))
          return shown !== undefined && shown.start > slide.start ? -1 : 1
        }
        this.#begin(element, (signal) => turn(element, wayTo, signal))
      }
      return this.#still
    }
    const pin = this.#still ? null : pinOf(node)
    if (pin !== null) {
      if (this.#now === null || this.#now.over) {
        this.#begin(pin.element, (signal) =>
          draw(target, pin, this.#scroller, signal)
        )
      }
      return true
    }
    return this.#still
  }

  stop() {
    this.#now?.stop.abort()
    this.#now = null
  }

  isMoving(): boolean {
    return this.#now?.over === false
  }

  isTurnedBy(event: Event): boolean {
    const path = event.composedPath()
    const decks = new Set(
      this.#slides.flatMap(({ element }) => element.parentElement ?? [])
    )
    return [...decks].some((deck) =>
      controlsOf(deck, slidesOf(deck)).some((control) => path.includes(control))
    )
  }
}
