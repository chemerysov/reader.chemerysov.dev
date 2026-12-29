// Scrolls a text to where it is read. The browser's own smooth scrolling is
// not used: Chrome drops one asked for just after the reader has scrolled by
// hand, and says nothing, and it takes a second over a long way.

// In milliseconds: to the next line, and as far as a glide goes.
const SHORTEST = 140
const LONGEST = 280

export class Glide {
  #frame = 0
  #to: number | null = null
  /** Where it has just put the text. */
  #put: number | null = null

  /** Sends `scroller` to `to`, in a window `height` high. */
  go(scroller: HTMLElement, to: number, height: number) {
    // On its way there already.
    if (this.#to !== null && Math.abs(this.#to - to) < 2) {
      return
    }
    this.stop()
    const set = (top: number) => {
      scroller.scrollTo({ top, behavior: "instant" })
      this.#put = scroller.scrollTop
    }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      set(to)
      return
    }
    // Most of a long way is jumped, so that the text is there at once.
    const far = height / 2
    const away = to - scroller.scrollTop
    const from = to - Math.sign(away) * Math.min(Math.abs(away), far)
    const lasts =
      SHORTEST + (LONGEST - SHORTEST) * Math.min(Math.abs(away) / far, 1)
    if (from !== scroller.scrollTop) {
      set(from)
    }
    this.#to = to
    let began: number | null = null
    const step = (now: number) => {
      began ??= now
      const share = Math.min((now - began) / lasts, 1)
      set(to + (from - to) * (1 - share) ** 3)
      if (share < 1) {
        this.#frame = requestAnimationFrame(step)
      } else {
        this.#to = null
      }
    }
    this.#frame = requestAnimationFrame(step)
  }

  /**
   * Whether it was this that scrolled the text to `top`, asked once for each
   * scroll: the text may come back to the same place by other means.
   */
  hasPut(top: number): boolean {
    const put = this.#put
    this.#put = null
    return put !== null && Math.abs(put - top) < 1
  }

  /** Leaves the text where it is, as when the reader scrolls it. */
  stop() {
    cancelAnimationFrame(this.#frame)
    this.#to = null
  }
}
