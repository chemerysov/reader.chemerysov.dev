// Moves the glass of `island.tsx` between the foot of the text and its side,
// and under a finger. Its frame and what is on it are set in every frame from
// the same value, so that the two sets of controls never overlap or lie cut
// at its edge: what goes fades early, the glass is bare for a moment, and
// what comes shows once the glass is nearly its size.

import {
  atSide,
  between,
  COLUMN,
  fit,
  FLIGHT,
  floatingFrame,
  type Frame,
  movedBy,
  type Place,
  type Point,
  reach,
  SETTLE,
  share,
  type Size,
  SLACK,
  STILL,
  THROWN,
} from "@/lib/island"
import { Motion, type Spring } from "@/lib/motion"

export type Parts = {
  /** What floats over the text: the notes, and below them the bar's place. */
  root: HTMLElement
  /** What the pill can be moved in. */
  room: HTMLElement
  /** The bar's place along the foot, as large as the bar. */
  slot: HTMLElement
  glass: HTMLElement
  /** Everything, as it lies along the foot. */
  dock: HTMLElement
  /** What is wanted at once, as it floats. */
  pill: HTMLElement
}

// How high above the foot the notes may reach, which the pill beside them
// moves them clear of, in rem.
const NOTES = 7
// The last part of a drag, which tells how fast it was let go of, in
// milliseconds.
const LAST = 80
// How much larger the pill is while it is held.
const HELD = 0.06
const GRASP: Spring = { duration: 0.2, bounce: 0.15 }

const rem = () =>
  Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches
const px = (value: number) => `${value}px`
const NONE = { width: 0, height: 0 }

type Drag = {
  pointer: number
  /** Where the finger came down, and the pill was. */
  from: Point
  place: Place
  trail: { at: number; point: Point }[]
  /** Whether the finger has moved far enough to be no press. */
  moves: boolean
}

export class Glass {
  readonly #parts: Parts
  readonly #onPlace: (place: Place) => void
  // From 0, floating, to 1, docked; and how far across and down it floats.
  readonly #docked: Motion
  readonly #x: Motion
  readonly #y: Motion
  // How far it has come up to the finger that drags it, from 0 to 1.
  readonly #held = new Motion(0)
  readonly #resized = new ResizeObserver(() => this.#measure())
  readonly #listening = new AbortController()
  // All measured from the bar's place, which is never moved.
  #area: Frame = { x: 0, y: 0, ...NONE }
  #dock: Size = NONE
  #pill: Size = NONE
  #gap = 0
  #still = false
  #frame = 0
  #drag: Drag | null = null
  #dragged = false

  constructor(
    parts: Parts,
    { floats, place }: { floats: boolean; place: Place },
    onPlace: (place: Place) => void
  ) {
    this.#parts = parts
    this.#onPlace = onPlace
    this.#docked = new Motion(floats ? 0 : 1)
    this.#x = new Motion(place.x)
    this.#y = new Motion(place.y)
    this.#measure()
    for (const part of [parts.room, parts.slot, parts.pill]) {
      this.#resized.observe(part)
    }
    const { glass } = parts
    const { signal } = this.#listening
    glass.addEventListener("pointerdown", this.#onDown, { signal })
    glass.addEventListener("pointermove", this.#onMove, { signal })
    glass.addEventListener("pointerup", this.#onUp, { signal })
    glass.addEventListener("pointercancel", this.#onUp, { signal })
    // Before the buttons hear of it: what was dragged was not pressed.
    glass.addEventListener(
      "click",
      (event) => {
        if (this.#dragged) {
          event.preventDefault()
          event.stopPropagation()
        }
      },
      { signal, capture: true }
    )
  }

  /** Floats, or lies along the foot. */
  fly(floats: boolean) {
    const target = floats ? 0 : 1
    if (this.#docked.target === target) {
      return
    }
    this.#release()
    this.#still = isStill()
    if (this.#still) {
      this.#docked.ease(target, STILL)
    } else {
      this.#docked.spring(target, FLIGHT)
    }
    this.#arrange()
    this.#go()
  }

  /** Floats there from now on, as set in another tab. */
  rest(place: Place) {
    if (
      this.#drag === null &&
      (this.#x.target !== place.x || this.#y.target !== place.y)
    ) {
      this.#settle(place, { x: 0, y: 0 })
    }
  }

  /** Leaves everything as the styles have it, along the foot. */
  stop() {
    cancelAnimationFrame(this.#frame)
    this.#resized.disconnect()
    this.#listening.abort()
    this.#clear()
  }

  // MARK: Dragging

  readonly #onDown = (event: PointerEvent) => {
    if (this.#docked.target === 1 || this.#drag !== null) {
      return
    }
    const point = { x: event.clientX, y: event.clientY }
    this.#dragged = false
    this.#drag = {
      pointer: event.pointerId,
      from: point,
      place: { x: this.#x.value, y: this.#y.value },
      trail: [{ at: event.timeStamp, point }],
      moves: false,
    }
  }

  readonly #onMove = (event: PointerEvent) => {
    const drag = this.#drag
    if (drag === null || drag.pointer !== event.pointerId) {
      return
    }
    const moved = drag.moves
    this.#follow(drag, event)
    if (drag.moves && !moved) {
      this.#parts.glass.setPointerCapture(event.pointerId)
    }
  }

  #follow(drag: Drag, event: PointerEvent) {
    const point = { x: event.clientX, y: event.clientY }
    const moved = { x: point.x - drag.from.x, y: point.y - drag.from.y }
    if (!drag.moves) {
      if (Math.hypot(moved.x, moved.y) < SLACK) {
        return
      }
      drag.moves = true
      this.#dragged = true
      if (!isStill()) {
        this.#held.spring(1, GRASP)
      }
    }
    // The last one is kept however old: a busy phone tells of few.
    const last = drag.trail.length - 1
    drag.trail = [
      ...drag.trail.filter(
        ({ at }, index) => index === last || event.timeStamp - at <= LAST
      ),
      { at: event.timeStamp, point },
    ]
    const place = movedBy(drag.place, moved, reach(this.#area, this.#pill))
    this.#x.set(place.x)
    this.#y.set(place.y)
    this.#go()
  }

  readonly #onUp = (event: PointerEvent) => {
    const drag = this.#drag
    if (drag === null || drag.pointer !== event.pointerId) {
      return
    }
    let speed = { x: 0, y: 0 }
    // A drag the system took away ends where it was. A busy phone may tell of
    // the finger's last way, or all of it, only as it lifts.
    if (event.type === "pointerup") {
      const { trail } = drag
      const recent = trail.findIndex(({ at }) => event.timeStamp - at <= LAST)
      // One point tells no speed. With none of late, the finger has rested,
      // and lifts where the last one was.
      const first = trail.at(recent === trail.length - 1 ? recent - 1 : recent)
      this.#follow(drag, event)
      if (first !== undefined && event.timeStamp > first.at) {
        const seconds = (event.timeStamp - first.at) / 1000
        speed = {
          x: (event.clientX - first.point.x) / seconds,
          y: (event.clientY - first.point.y) / seconds,
        }
      }
    }
    this.#release()
    if (!drag.moves) {
      return
    }
    // Let go, it goes on to where it was thrown, and to the side nearest to
    // there.
    const place = atSide(
      movedBy(
        { x: this.#x.value, y: this.#y.value },
        { x: speed.x * THROWN, y: speed.y * THROWN },
        reach(this.#area, this.#pill)
      )
    )
    this.#settle(place, speed)
    this.#onPlace(place)
  }

  #release() {
    this.#drag = null
    this.#held.spring(0, GRASP)
  }

  #settle(place: Place, speed: Point) {
    this.#still = isStill()
    const room = reach(this.#area, this.#pill)
    const send = (motion: Motion, to: number, by: number) => {
      if (this.#still) {
        motion.ease(to, STILL)
        return
      }
      // No faster than takes it there, or it would leave the screen.
      const most = (Math.abs(to - motion.value) * 2 * Math.PI) / SETTLE.duration
      motion.spring(to, SETTLE, Math.min(Math.max(by, -most), most))
    }
    send(this.#x, place.x, speed.x / room.width)
    send(this.#y, place.y, speed.y / room.height)
    this.#arrange()
    this.#go()
  }

  // MARK: Drawing

  #measure() {
    const { root, slot, pill } = this.#parts
    const room = this.#parts.room.getBoundingClientRect()
    // Out of sight, as behind the library.
    if (room.width === 0 || room.height === 0) {
      return
    }
    // Side by side where the screen is too low for a column.
    pill.toggleAttribute("data-row", room.height < COLUMN * rem())
    const place = slot.getBoundingClientRect()
    this.#area = {
      x: room.left - place.left,
      y: room.top - place.top,
      width: room.width,
      height: room.height,
    }
    this.#dock = { width: place.width, height: place.height }
    this.#pill = { width: pill.offsetWidth, height: pill.offsetHeight }
    this.#gap = Number.parseFloat(getComputedStyle(root).rowGap) || 0
    this.#arrange()
    this.#draw()
  }

  /** Has the notes at the foot stand clear of the pill. */
  #arrange() {
    const { style } = this.#parts.root
    const { target: x } = this.#x
    const { target: y } = this.#y
    const frame = floatingFrame(this.#area, this.#pill, { x, y })
    const isBeside =
      this.#docked.target === 0 &&
      frame.y + frame.height > this.#dock.height - NOTES * rem()
    const room = px(isBeside ? frame.width : 0)
    style.setProperty("--beside-left", x < 0.5 ? room : "0px")
    style.setProperty("--beside-right", x < 0.5 ? "0px" : room)
  }

  #go() {
    if (this.#frame !== 0) {
      return
    }
    let last: number | null = null
    const step = (now: number) => {
      const seconds = last === null ? 0 : (now - last) / 1000
      last = now
      const motions = [this.#docked, this.#x, this.#y, this.#held]
      for (const motion of motions) {
        motion.step(seconds)
      }
      this.#draw()
      this.#frame = motions.some((motion) => motion.moving)
        ? requestAnimationFrame(step)
        : 0
    }
    this.#frame = requestAnimationFrame(step)
  }

  #draw() {
    const docked = this.#docked.value
    if (docked === 1 && !this.#docked.moving) {
      this.#clear()
      return
    }
    const { root, glass, dock, pill } = this.#parts
    const floating = floatingFrame(this.#area, this.#pill, {
      x: this.#x.value,
      y: this.#y.value,
    })
    const foot: Frame = { x: 0, y: 0, ...this.#dock }
    // Without motion the glass fades where it was and comes up where it goes.
    const by = this.#still ? Math.round(docked) : docked
    const frame = between(floating, foot, by)
    const shown = this.#still ? Math.min(1, Math.abs(2 * docked - 1)) : 1

    glass.style.width = px(frame.width)
    glass.style.height = px(frame.height)
    glass.style.transform = `translate(${frame.x}px, ${frame.y}px) scale(${1 + HELD * this.#held.value})`
    glass.style.opacity = String(shown)
    // Round at both ends as a pill, and less so along the foot.
    const round = Math.min(this.#pill.width, this.#pill.height) / 2
    glass.style.borderRadius = `calc(${round}px + (var(--radius-xl) - ${round}px) * ${by})`

    const pillShown = 1 - share(docked, 0, 0.3)
    pill.style.opacity = String(pillShown)
    pill.style.visibility = pillShown > 0 ? "visible" : "hidden"
    pill.style.transform = `translate(-50%, -50%) scale(${fit(this.#pill, frame)})`

    const dockShown = share(docked, 0.55, 1) * shown
    const x = frame.x + (frame.width - foot.width) / 2
    const y = frame.y + (frame.height - foot.height) / 2
    dock.style.opacity = String(dockShown)
    dock.style.visibility = dockShown > 0 ? "visible" : "hidden"
    dock.style.transform = `translate(${x}px, ${y}px) scale(${fit(foot, frame)})`

    // The notes come down to the foot when the bar leaves it.
    root.style.setProperty("--sunk", px((foot.height + this.#gap) * (1 - by)))
  }

  #clear() {
    const { root, glass, dock, pill } = this.#parts
    for (const part of [glass, dock, pill]) {
      for (const name of [
        "width",
        "height",
        "transform",
        "opacity",
        "border-radius",
        "visibility",
      ]) {
        part.style.removeProperty(name)
      }
    }
    root.style.removeProperty("--sunk")
  }
}
