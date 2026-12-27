// A player that stands for the one in the extension's page out of sight
// (`offscreen.ts`): what it is asked goes there, and what it says of the
// reading is what that page last told it.

import type { Span } from "@/lib/segments"
import { DEFAULTS, type Settings } from "@/lib/settings-defaults"
import type { ModelId } from "@/speech/catalog"
import type { Player, PlayerState, Position } from "@/speech/speech-player"

import {
  type FromPlayer,
  PLAYER_PORT,
  type ToBackground,
  type ToPlayer,
  whyClosed,
} from "./protocol"

const STARTING: PlayerState = {
  status: "starting",
  setup: null,
  megabytes: 0,
  loadProgress: null,
  pending: false,
  chunkIndex: 0,
  chunkCount: 0,
  times: null,
  buffering: false,
  error: null,
  speed: 1,
  language: null,
  native: true,
  sample: false,
  finished: false,
}

// How long a page waits to be told the settings, in milliseconds.
const SETTLING = 3000

const isReading = ({ status }: PlayerState) =>
  status === "playing" || status === "paused"

export class RemotePlayer implements Player {
  #port: chrome.runtime.Port | null = null
  #opening: Promise<chrome.runtime.Port | null> | null = null
  #listeners = new Set<() => void>()
  #state = STARTING
  #position: Position | null = null
  // Until the settings are told.
  #settings = DEFAULTS
  /** Where the sentence last heard of a reading starts. */
  #place: number | null = null
  #settled = Promise.withResolvers<void>()
  /** What this page had read, to go on with if the player's page closes. */
  #text: { text: string; end: number } | null = null
  /** The player's page closed under a reading, which waits to be resumed. */
  #lost = false
  /** A reading was asked for that the player has not said anything of yet. */
  #asking = false
  /** Who waits for the answer to a question, by its number. */
  #forgetting = new Map<number, () => void>()
  #counting = new Map<number, (models: Map<ModelId, number>) => void>()
  #asked = 0
  #gone: () => void

  /**
   * `gone` is called when the extension was updated or removed under the
   * page, after which nothing of it can be reached from here.
   */
  constructor(gone: () => void = () => undefined) {
    this.#gone = gone
    void this.#open()
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  getSnapshot = () => this.#state

  /** The settings, which are kept with the player. */
  settings = () => this.#settings

  change(changes: Partial<Settings>) {
    this.#settings = { ...this.#settings, ...changes }
    this.#announce()
    this.#send({ type: "change", changes })
  }

  reset() {
    this.#send({ type: "reset" })
  }

  /** Where the sentence last heard starts, also once nothing is read. */
  place = () => this.#place

  /** The text of the page has changed, and that place is elsewhere in it. */
  movedTo(place: number) {
    this.#place = place
  }

  /** Once the settings are known, or are not to be had. */
  settled(): Promise<void> {
    void this.#open()
    return Promise.race([
      this.#settled.promise,
      new Promise<void>((resolve) => setTimeout(resolve, SETTLING)),
    ])
  }

  read(text: string, span?: Span) {
    this.#text = { text, end: span?.end ?? text.length }
    this.#place = span?.start ?? 0
    this.#lost = false
    this.#ask({ type: "read", text, span: span ?? null })
  }

  sample(text: string) {
    this.#text = null
    this.#ask({ type: "sample", text })
  }

  /**
   * Asks for a reading, which is under way from now on: what the player says
   * before it has heard of it is of the time before.
   */
  #ask(message: ToPlayer) {
    this.#asking = true
    this.#update({
      ...this.#state,
      pending: true,
      finished: false,
      error: null,
    })
    this.#send(message)
  }

  pause() {
    this.#send({ type: "pause" })
  }

  resume() {
    const text = this.#text
    if (this.#lost && text !== null) {
      // From the sentence it had come to.
      const start = this.#position?.chunk.start ?? 0
      this.read(text.text, { start, end: text.end })
      return
    }
    this.#send({ type: "resume" })
  }

  leave() {
    this.#asking = false
    this.#send({ type: "leave" })
  }

  stop() {
    this.#asking = false
    if (this.#lost) {
      this.#lost = false
      this.#update({ ...this.#state, status: "ready" })
      return
    }
    this.#send({ type: "stop" })
  }

  step(direction: 1 | -1) {
    this.#send({ type: "step", direction })
  }

  setSpeed(speed: number) {
    this.#send({ type: "speed", speed })
  }

  forget(model?: ModelId): Promise<void> {
    return new Promise((resolve) => {
      const id = ++this.#asked
      this.#forgetting.set(id, resolve)
      this.#send({ type: "forget", id, model: model ?? null })
    })
  }

  kept(): Promise<Map<ModelId, number>> {
    return new Promise((resolve) => {
      const id = ++this.#asked
      this.#counting.set(id, resolve)
      this.#send({ type: "kept", id })
    })
  }

  position(): Position | null {
    return isReading(this.#state) ? this.#position : null
  }

  /**
   * Lets go of the player: a reading of this page ends with it. What is asked
   * for later connects to it anew.
   */
  close() {
    const port = this.#port
    if (port !== null) {
      this.#lost = false
      this.#text = null
      this.#apart()
      this.#update({ ...this.#state, status: "ready", pending: false })
      port.disconnect()
    }
  }

  #send(message: ToPlayer) {
    void this.#open().then((port) => {
      try {
        port?.postMessage(message)
      } catch {
        // Closed in the meantime; its disconnection says so.
      }
    })
  }

  /** The connection to the player, whose page is opened first if need be. */
  #open(): Promise<chrome.runtime.Port | null> {
    if (this.#port !== null) {
      return Promise.resolve(this.#port)
    }
    this.#opening ??= this.#connect().finally(() => {
      this.#opening = null
    })
    return this.#opening
  }

  async #connect(): Promise<chrome.runtime.Port | null> {
    try {
      const wake: ToBackground = { type: "wake" }
      await chrome.runtime.sendMessage(wake)
      const port = chrome.runtime.connect({ name: PLAYER_PORT })
      port.onMessage.addListener((message: FromPlayer) => this.#hear(message))
      port.onDisconnect.addListener(() => {
        whyClosed()
        this.#closed(port)
      })
      this.#port = port
      return port
    } catch {
      this.#asking = false
      if (chrome.runtime?.id === undefined) {
        this.#gone()
      } else {
        // The page was put aside while it waited for an answer.
        this.#update({ ...this.#state, status: "ready", pending: false })
      }
      return null
    }
  }

  /** The connection is over: nothing more is heard of what was asked. */
  #apart() {
    this.#port = null
    this.#asking = false
    // The settings may change before the next one.
    this.#settled = Promise.withResolvers()
    for (const done of this.#forgetting.values()) {
      done()
    }
    this.#forgetting.clear()
    for (const done of this.#counting.values()) {
      done(new Map())
    }
    this.#counting.clear()
  }

  #closed(port: chrome.runtime.Port) {
    if (this.#port !== port) {
      return
    }
    this.#apart()
    // An extension updated or removed leaves its scripts in the pages,
    // where they can reach nothing of it.
    if (chrome.runtime?.id === undefined) {
      this.#gone()
      return
    }
    // The player's page closes after a long silence. A reading it held is
    // kept as paused, and goes on when it is resumed.
    if (isReading(this.#state) && !this.#state.sample && this.#text !== null) {
      this.#lost = true
      this.#update({ ...this.#state, status: "paused", buffering: false })
    } else {
      this.#update({ ...this.#state, status: "ready", pending: false })
    }
  }

  #hear(message: FromPlayer) {
    switch (message.type) {
      case "state": {
        const { state } = message
        const begun =
          state.pending ||
          isReading(state) ||
          state.status === "error" ||
          state.error !== null
        if (this.#asking && !begun) {
          this.#update({ ...state, pending: true })
          return
        }
        this.#asking = false
        this.#update(state)
        return
      }
      case "position":
        // The place it had come to stays known after the reading.
        if (message.position !== null) {
          this.#position = message.position
          if (!this.#state.sample) {
            this.#place = message.position.chunk.start
          }
        }
        return
      case "settings":
        this.#settings = message.settings
        this.#settled.resolve()
        this.#announce()
        return
      case "forgot":
        this.#forgetting.get(message.id)?.()
        this.#forgetting.delete(message.id)
        return
      case "kept":
        this.#counting.get(message.id)?.(new Map(message.models))
        this.#counting.delete(message.id)
    }
  }

  #update(state: PlayerState) {
    // A reading begun anew has not come to any place yet.
    if (!isReading(state) && !this.#lost) {
      this.#position = null
    }
    this.#state = state
    this.#announce()
  }

  #announce() {
    for (const listener of this.#listeners) {
      listener()
    }
  }
}
