// A value on its way to another, frame by frame: on a spring, or eased where
// motion is not wanted. A new target on the way is gone to from where the
// value is, on a spring also at the speed it has.

/** How long a spring takes, in seconds, and how far it swings past its end. */
export type Spring = { duration: number; bounce: number }

// The longest step a spring is worked out over, in seconds.
const STEP = 0.004
// The longest frame, after which a tab was out of sight.
const FRAME = 0.064
// How near its end a value has to be, and how slow, to be there.
const NEAR = 0.0005
const SLOW = 0.01

export class Motion {
  #value: number
  #target: number
  #velocity = 0
  #spring: Spring | null = null
  // Of an eased way: where it began, how long it has gone on and lasts.
  #eased = { from: 0, elapsed: 0, lasts: 0 }

  constructor(value: number) {
    this.#value = value
    this.#target = value
  }

  get value(): number {
    return this.#value
  }

  get target(): number {
    return this.#target
  }

  get moving(): boolean {
    return this.#value !== this.#target || this.#velocity !== 0
  }

  /** Puts the value there at once. */
  set(value: number) {
    this.#value = value
    this.#target = value
    this.#velocity = 0
  }

  /** Sends the value there on a spring, at a speed given it by a throw. */
  spring(target: number, spring: Spring, velocity = this.#velocity) {
    this.#target = target
    this.#spring = spring
    this.#velocity = velocity
  }

  /** Sends the value there in so many seconds, slowly at both ends. */
  ease(target: number, seconds: number) {
    this.#target = target
    this.#spring = null
    this.#velocity = 0
    this.#eased = { from: this.#value, elapsed: 0, lasts: seconds }
  }

  /** Moves the value on by a frame of so many seconds. */
  step(seconds: number) {
    if (!this.moving) {
      return
    }
    const frame = Math.min(seconds, FRAME)
    if (this.#spring === null) {
      const { from, lasts } = this.#eased
      this.#eased.elapsed += frame
      const share = Math.min(this.#eased.elapsed / lasts, 1)
      const by = share < 0.5 ? 2 * share ** 2 : 1 - 2 * (1 - share) ** 2
      this.#value =
        share === 1 ? this.#target : from + (this.#target - from) * by
      return
    }
    const { duration, bounce } = this.#spring
    const stiffness = ((2 * Math.PI) / duration) ** 2
    const damping = (4 * Math.PI * (1 - bounce)) / duration
    for (let left = frame; left > 0; left -= STEP) {
      const step = Math.min(left, STEP)
      this.#velocity +=
        (stiffness * (this.#target - this.#value) - damping * this.#velocity) *
        step
      this.#value += this.#velocity * step
    }
    if (
      Math.abs(this.#value - this.#target) < NEAR &&
      Math.abs(this.#velocity) < SLOW
    ) {
      this.set(this.#target)
    }
  }
}
