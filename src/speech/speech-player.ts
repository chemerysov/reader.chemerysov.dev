import { handheld } from "@/lib/device"
import { sentencesOf, type Span } from "@/lib/segments"

import { type Device, type ModelId, voiceFor } from "./catalog"
import type { Chunk } from "./chunks"
import { forgetModels, keptModels, type Setup } from "./files"
import type { Language } from "./languages"
import type { FromWorker, Preferences, ToWorker } from "./messages"
import { pauseAcross, pauseBetween } from "./pauses"
import { Remaining, type Times } from "./remaining"
import type { Speaker, StartSpeaker } from "./speaker"
import { speeds } from "./speed"
import { stretch } from "./stretch"
import type { WordTiming } from "./timing"

export type PlayerStatus =
  /** Looking for the voice in this browser. */
  | "starting"
  /** The voice is not downloaded, and nothing has asked for it yet. */
  | "idle"
  | "loading"
  | "ready"
  | "playing"
  | "paused"
  /** The voice could not be loaded; reading again tries again. */
  | "error"

export type PlayerState = {
  status: PlayerStatus
  /** What speaks: the voice loaded, loading, or to be downloaded. */
  setup: Setup | null
  /** Megabytes the first reading downloads, while idle. */
  megabytes: number
  /** Download progress from 0 to 1, when known. */
  loadProgress: number | null
  /** A reading is waiting for the voice to load. */
  pending: boolean
  /**
   * Index of the chunk being spoken, among all of the text's; a stretch of the
   * text read by itself is counted by itself.
   */
  chunkIndex: number
  chunkCount: number
  /**
   * What was read and what is left, in seconds at a speed of 1, once known;
   * never of a reading that goes on beyond its text.
   */
  times: Times | null
  /** Playing, but the next chunk is not generated yet. */
  buffering: boolean
  error: string | null
  speed: number
  /** The language the text being read was taken to be in. */
  language: Language | null
  /** Whether the voice speaks that language, or only does its best. */
  native: boolean
  /** What is read is a sample of a voice, not the reader's text. */
  sample: boolean
  /** The last reading ran to its end, rather than being stopped. */
  finished: boolean
}

/** What is being heard: the chunk, and the word in it once there is one. */
export type Position = { chunk: Chunk; word: WordTiming | null }

/**
 * A player as the bar, the reading layer, the voices and the settings use
 * it. The browser extension has one that stands for a player in another
 * page (`extension/src/remote-player.ts`).
 */
export type Player = Pick<
  SpeechPlayer,
  | "subscribe"
  | "getSnapshot"
  | "read"
  | "sample"
  | "pause"
  | "resume"
  | "leave"
  | "stop"
  | "step"
  | "setSpeed"
  | "forget"
  | "kept"
  | "position"
>

/** Where the models may run, as the reader set it. */
export type DeviceChoice = Device | "auto"

// Speech is generated this many seconds of listening ahead of what is heard,
// so that a long sentence after a short one is ready in time, and no further,
// so that a reading stopped early has cost little.
const AHEAD_SECONDS = 45
// The audio handed to the browser ahead of time: enough that a tab in the
// background, whose timers run late, never runs dry.
const SCHEDULED_SECONDS = 12
// A reading starts, and goes on after running dry, once this much listening
// is ready or the piece after the first is, so that it does not start only
// to stop again.
const READY_SECONDS = 4
// The next part of a document is asked for this many chunks before the end of
// what is known of it.
const NEAR_END = 3
// Chunks kept after they are heard, for stepping back.
const KEPT_BEHIND = 3

// Audio that starts now is started a moment later, so that its first sound is
// never cut off, as a slow device could do to audio meant to start at once.
const START_LEAD = 0.05
// Kept running after the last words, beside the time the browser says audio
// takes to get out, which some do not say and headphones can exceed.
const LAST_WORDS = 0.5

type Generated = {
  samples: Float32Array<ArrayBuffer>
  sampleRate: number
}

type Scheduled = {
  index: number
  source: AudioBufferSourceNode
  /** When it starts, on the audio clock. */
  at: number
  /** Where in the chunk's audio it starts, in seconds. */
  offset: number
  /** How long it plays, in seconds of the audio clock. */
  length: number
  /** The seconds of speech gone by after so many of the audio clock. */
  placeAt: (seconds: number) => number
}

/**
 * A stretch of a longer whole that is read part by part, as a document is
 * page by page: its text, and where that text starts in the whole.
 */
export type Part = { text: string; base: number }

/** The part after the one that starts at `base`, or null after the last. */
type Next = (base: number) => Promise<Part | null>

/** Where a text that is read sits in a longer whole. */
export type Within = {
  /** Where the text starts in the whole. */
  base: number
  /** Given for a reading that goes on beyond its text. */
  next?: Next
  /**
   * Given where the whole has parts before the text: the one before that at
   * `base`, or null before the first, and what comes after it when it is
   * read.
   */
  before?: Before
}

type Before = { part: Next; next: Next }

/** A chunk, placed in the whole, and the part of the reading it is of. */
type Piece = Chunk & { part: number }

type Reading = {
  /** The texts read so far, the first being the one the reading began in. */
  parts: Part[]
  /** Where its chunks begin in the first part, which may be before it. */
  counted: number
  /** Where the reading starts in the whole. */
  start: number
  /** Where the last part known ends in the whole. */
  end: number
  /** What gives the parts after the first. */
  next: Next | null
  /** What gives the part before the first. */
  before: Before | null
  /** The part before the first was asked for and has not come yet. */
  returning: boolean
  /** Parts may still come. */
  open: boolean
  /** The next part was asked for and has not come yet. */
  asking: boolean
}

/** Where the last sentence of a text starts, or null where it has none. */
const lastSentence = (text: string): number | null =>
  sentencesOf(text).findLast(({ start, end }) =>
    /[\p{L}\p{N}]/u.test(text.slice(start, end))
  )?.start ?? null

/**
 * Reads text aloud with the speech a speaker makes, the speech worker's in the
 * app and a recording's on the landing page. Holds one reading at a time; every
 * new reading or stop starts a new session and ignores late replies from the
 * previous one.
 */
export class SpeechPlayer {
  #startSpeaker: StartSpeaker
  #speaker: Speaker | null = null
  #listeners = new Set<() => void>()
  #state: PlayerState = {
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
    speed: speeds.saved(),
    language: null,
    native: true,
    sample: false,
    finished: false,
  }
  #preferences: Preferences
  #device: DeviceChoice
  #context: AudioContext | null = null
  #session = 0
  #reading: Reading | null = null
  /** The voice was changed while the reading was paused. */
  #stale = false
  #chunks: Piece[] = []
  #words = new Map<number, WordTiming[]>()
  #audio = new Map<number, Generated>()
  #scheduled: Scheduled[] = []
  /** The audio that ended last, which may still be heard. */
  #ended: Scheduled | null = null
  /** The chunk being heard, or the next to be. */
  #played = 0
  /** The chunk the worker is generating. */
  #generating: number | null = null
  #nextStartTime = 0
  #remaining = new Remaining()
  #playback = new AbortController()
  #latency = 0
  #detections = new Map<number, (language: Language) => void>()
  #detectionId = 0

  constructor(
    preferences: Preferences,
    device: DeviceChoice,
    startSpeaker: StartSpeaker
  ) {
    this.#preferences = preferences
    this.#device = device
    this.#startSpeaker = startSpeaker
    this.#start()
  }

  #start() {
    this.#speaker = this.#startSpeaker(
      (message) => this.#handle(message),
      // One that stopped is in no known state, so it is ended, and the next
      // reading starts another.
      (error) => {
        this.#speaker?.end()
        this.#speaker = null
        this.#fail(error || "The speech engine stopped.")
      }
    )
    this.#post({
      type: "start",
      device: this.#device,
      handheld,
    })
    this.#post({
      type: "use",
      preferences: this.#preferences,
      download: false,
    })
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  getSnapshot = () => this.#state

  /**
   * Starts reading the text, or the span of it given, first loading the voice
   * if it is not loaded. Call from a user gesture. `within` places the text
   * in a longer whole, whose places everything the player says is then in,
   * and may give the parts the reading goes on to.
   */
  read(text: string, span?: Span, within?: Within) {
    this.#begin(text, span, false, false, within)
  }

  /**
   * Lets audio start, as browsers allow only from a press. For a reading
   * whose text is not at hand yet when it is asked for: call this in the
   * press, and `read` when the text is.
   */
  unlock() {
    this.#unlockAudio()
  }

  /** Reads a few words as a sample of the voice now chosen. */
  sample(text: string) {
    this.#begin(text, undefined, true)
  }

  /**
   * `anew` generates the speech again, as a change of voice needs. The
   * sentences are counted from `since` on: from the start of the text when
   * it is read to its end, else from the start of what is read.
   */
  #begin(
    text: string,
    span: Span | undefined,
    sample: boolean,
    anew = false,
    within?: Within,
    since?: number
  ) {
    const base = within?.base ?? 0
    const from = span?.start ?? 0
    const to = span?.end ?? text.length
    const counted = since ?? (to === text.length ? 0 : from)
    const next = within?.next ?? null
    // A sentence of the reading under way is gone to, not started over.
    const reading = this.#reading
    if (
      !anew &&
      reading !== null &&
      span !== undefined &&
      !sample &&
      reading.parts.some((part) => part.base === base && part.text === text) &&
      // To the same end: on through the whole, or to where this one stops.
      (next !== null
        ? reading.next !== null && to === text.length
        : reading.next === null && reading.end === base + to) &&
      this.#state.status === "playing"
    ) {
      const index = this.#chunks.findIndex(
        (chunk) => chunk.start === base + from
      )
      if (index !== -1) {
        this.#seek(index)
        return
      }
    }
    this.stop()
    this.#unlockAudio()
    if (this.#speaker === null) {
      this.#start()
    }
    this.#reading = {
      parts: [{ text, base }],
      counted,
      start: base + from,
      end: base + to,
      next,
      before: within?.before ?? null,
      returning: false,
      open: next !== null,
      asking: false,
    }
    this.#stale = false
    this.#session++
    this.#update({
      // With the voice loaded, the reading is under way at once, though its
      // first sound is still being made.
      status: this.#state.status === "ready" ? "playing" : this.#state.status,
      pending: true,
      buffering: true,
      chunkIndex: 0,
      chunkCount: 0,
      times: null,
      error: null,
      sample,
      finished: false,
    })
    this.#post({
      type: "read",
      requestId: this.#session,
      part: 0,
      text,
      counted,
      from,
      to,
      preferences: this.#preferences,
    })
  }

  pause() {
    if (this.#state.status !== "playing" || this.#context === null) {
      return
    }
    void this.#context.suspend()
    this.#update({ status: "paused" })
  }

  resume() {
    if (this.#state.status !== "paused" || this.#context === null) {
      return
    }
    if (this.#stale) {
      this.#again()
      return
    }
    void this.#context.resume()
    this.#update({ status: "playing" })
  }

  /**
   * Falls silent as the reader goes to another page: a reading is paused, to
   * be resumed on the way back, and one still waiting for its first words, or
   * a sample, is dropped.
   */
  leave() {
    if (this.#state.pending || this.#state.sample) {
      this.stop()
    } else {
      this.pause()
    }
  }

  /** Ends the reading, or drops the one waiting for the voice. */
  stop() {
    this.#reading = null
    this.#reset()
    // Releases the audio hardware while nothing is being read.
    void this.#context?.suspend()
    if (this.#state.status === "playing" || this.#state.status === "paused") {
      this.#update({
        status: "ready",
        pending: false,
        chunkIndex: 0,
        chunkCount: 0,
        times: null,
        buffering: false,
      })
    } else if (this.#state.pending) {
      this.#update({ pending: false })
    }
  }

  /** Goes a sentence back or forward in the reading. */
  step(direction: 1 | -1) {
    const { status } = this.#state
    if (status !== "playing" && status !== "paused") {
      return
    }
    const to = this.#played + direction
    if (to < 0) {
      this.#stepBefore()
    } else if (this.#chunks.length === 0) {
      // Its sentences are not known yet, a moment after it began.
      return
    } else if (to < this.#chunks.length) {
      this.#seek(to)
    } else if (this.#reading?.open === true) {
      // Past what is known of a document, whose next part is waited for.
      this.#seek(this.#chunks.length)
    } else {
      this.stop()
    }
  }

  /** Goes to the sentence before the one the reading began with. */
  #stepBefore() {
    const reading = this.#reading
    const [part] = reading?.parts ?? []
    if (reading === null || part === undefined || reading.returning) {
      return
    }
    const last = lastSentence(
      part.text.slice(0, (this.#chunks[0]?.start ?? reading.start) - part.base)
    )
    if (last !== null) {
      this.#beginAt(
        part,
        last,
        reading.next === null ? reading.end - part.base : part.text.length,
        reading.next
      )
      return
    }
    const { before } = reading
    if (before === null) {
      this.#seek(0)
      return
    }
    // The end of the part before.
    reading.returning = true
    void before
      .part(part.base)
      .catch(() => null)
      .then((found) => {
        if (reading !== this.#reading) {
          return
        }
        reading.returning = false
        // Unless the reading has been stepped on meanwhile.
        if (this.#played !== 0) {
          return
        }
        const start = found === null ? null : lastSentence(found.text)
        if (found === null || start === null) {
          this.#seek(0)
          return
        }
        this.#beginAt(found, start, found.text.length, before.next)
      })
  }

  /** Starts the reading under way again from an earlier place. */
  #beginAt(part: Part, start: number, end: number, next: Next | null) {
    const paused = this.#state.status === "paused"
    const before = this.#reading?.before ?? null
    this.#begin(part.text, { start, end }, false, true, {
      base: part.base,
      ...(next !== null && { next }),
      ...(before !== null && { before }),
    })
    if (paused) {
      this.pause()
    }
  }

  /**
   * Plays at `speed` from now on, the audio already scheduled included: it is
   * scheduled again from the point being heard.
   */
  setSpeed(speed: number) {
    if (!speeds.has(speed) || speed === this.#state.speed) {
      return
    }
    speeds.save(speed)
    this.#update({ speed })
    const context = this.#context
    const current = this.#scheduled[0]
    if (context === null || current === undefined) {
      return
    }
    const offset =
      current.offset +
      current.placeAt(Math.max(0, context.currentTime - current.at))
    this.#unschedule()
    this.#pump(offset)
  }

  /**
   * Takes the reader's choice of voices and language. A reading under way
   * starts its sentence again in the voice now chosen for its language; one
   * that is paused does when it is resumed.
   */
  setPreferences(preferences: Preferences) {
    const before = this.#preferences
    this.#preferences = preferences
    if (this.#reading === null) {
      this.#post({ type: "use", preferences, download: false })
      return
    }
    const { language, status, pending } = this.#state
    // A reading still waiting for its sentences was asked for with the old
    // choice, whatever the language of the reading before it.
    if (
      !pending &&
      language !== null &&
      preferences.language === before.language
    ) {
      const was = voiceFor(before, language).ref
      const now = voiceFor(preferences, language).ref
      if (
        was.model === now.model &&
        was.voice === now.voice &&
        preferences.skips.marks === before.skips.marks &&
        preferences.skips.parentheses === before.skips.parentheses &&
        preferences.skips.brackets === before.skips.brackets
      ) {
        return
      }
    }
    if (status === "paused") {
      this.#stale = true
    } else {
      this.#again()
    }
  }

  /** Starts the reading under way again from the sentence it is at. */
  #again() {
    const reading = this.#reading
    if (reading === null) {
      return
    }
    const piece = this.#chunks[this.#played]
    // Between two parts, from the end of the one that was read.
    const part =
      piece === undefined ? reading.parts.at(-1)! : reading.parts[piece.part]!
    const begun = this.#chunks.length > 0 || reading.parts.length > 1
    const start =
      piece !== undefined
        ? piece.start - part.base
        : begun
          ? part.text.length
          : reading.start - part.base
    this.#begin(
      part.text,
      {
        start,
        end: reading.next === null ? reading.end - part.base : part.text.length,
      },
      this.#state.sample,
      true,
      {
        base: part.base,
        ...(reading.next !== null && { next: reading.next }),
        ...(reading.before !== null && { before: reading.before }),
      },
      part === reading.parts[0] ? reading.counted : 0
    )
  }

  /**
   * Removes a model's files from this browser, or every model's. The worker
   * is started again, so that nothing removed stays loaded in it.
   */
  async forget(model?: ModelId) {
    this.stop()
    await forgetModels(model)
    this.#speaker?.end()
    this.#update({ status: "starting", setup: null, loadProgress: null })
    this.#start()
  }

  /** The models this browser keeps, and their megabytes. */
  kept(): Promise<Map<ModelId, number>> {
    return keptModels()
  }

  /** Runs the models elsewhere, in a worker of its own. */
  setDevice(device: DeviceChoice) {
    if (device === this.#device) {
      return
    }
    this.#device = device
    this.stop()
    this.#speaker?.end()
    this.#update({ status: "starting", setup: null, loadProgress: null })
    this.#start()
  }

  /** The language a text is in. */
  detect(text: string): Promise<Language> {
    return new Promise((resolve) => {
      const id = ++this.#detectionId
      this.#detections.set(id, resolve)
      this.#post({ type: "detect", id, text })
    })
  }

  /**
   * Where in the text the sentence being read starts, while a reading plays
   * or is paused: where a reading stopped now would go on from.
   */
  place(): number | null {
    const { status } = this.#state
    return status === "playing" || status === "paused"
      ? (this.#chunks[this.#played]?.start ?? null)
      : null
  }

  /** What is being heard now, while a reading plays or is paused. */
  position(): Position | null {
    const context = this.#context
    const { status } = this.#state
    if (context === null || (status !== "playing" && status !== "paused")) {
      return null
    }
    const heard = context.currentTime - this.#late(context)
    const playing = [this.#ended, ...this.#scheduled].find(
      (scheduled) =>
        scheduled !== null && heard < scheduled.at + scheduled.length
    )
    if (playing === undefined || playing === null) {
      // Between chunks, the one coming next.
      const chunk = this.#chunks[this.#played]
      return chunk === undefined ? null : { chunk, word: null }
    }
    const chunk = this.#chunks[playing.index]
    if (chunk === undefined) {
      return null
    }
    const time =
      playing.offset + playing.placeAt(Math.max(0, heard - playing.at))
    // The word last begun, which stays through the pause after it.
    const words = this.#words.get(playing.index) ?? []
    const word = words.findLast((each) => each.from <= time) ?? null
    return { chunk, word }
  }

  /**
   * How far the audio clock runs ahead of the speaker: the time audio takes to
   * get out, which can be a fifth of a second with wireless headphones. A
   * browser reports none for a moment after a pause; the last it gave stands
   * until it gives another.
   */
  #late(context: AudioContext): number {
    if (context.outputLatency > 0) {
      this.#latency = context.outputLatency
    }
    return this.#latency + (context.baseLatency || 0)
  }

  #reset() {
    this.#session++
    this.#unschedule()
    this.#ended = null
    this.#chunks = []
    this.#words.clear()
    this.#audio.clear()
    this.#played = 0
    this.#generating = null
  }

  /** Stops the scheduled audio without counting it as finished. */
  #unschedule() {
    // Removes the ended listeners first, so that stopping the sources does not
    // count as them finishing.
    this.#playback.abort()
    this.#playback = new AbortController()
    for (const scheduled of this.#scheduled) {
      scheduled.source.stop()
    }
    this.#scheduled = []
    this.#nextStartTime = 0
  }

  // Browsers only let audio start from a user gesture, so the context is
  // created and resumed then rather than when audio arrives. It stays running
  // while a reading waits for the voice.
  #unlockAudio() {
    // Speech is what the page is for, so Safari treats it as playback, like a
    // podcast: on an iPhone it plays with the silent switch on.
    if ("audioSession" in navigator) {
      const session: unknown = navigator.audioSession
      if (
        typeof session === "object" &&
        session !== null &&
        "type" in session
      ) {
        session.type = "playback"
      }
    }
    this.#context ??= new AudioContext()
    void this.#context.resume()
  }

  #handle(message: FromWorker) {
    switch (message.type) {
      case "detected":
        this.#detections.get(message.id)?.(message.language)
        this.#detections.delete(message.id)
        return
      case "status":
        this.#status(message)
        return
    }
    if (message.requestId !== this.#session) {
      return
    }
    switch (message.type) {
      case "chunks": {
        const reading = this.#reading
        const part = reading?.parts[message.part]
        if (reading === null || part === undefined) {
          return
        }
        // Placed in the whole, as everything said of the reading is.
        const pieces = message.chunks.map((chunk) => ({
          ...chunk,
          start: chunk.start + part.base,
          part: message.part,
        }))
        if (message.part > 0) {
          reading.asking = false
          this.#chunks = [...this.#chunks, ...pieces]
          this.#update({ chunkCount: this.#chunks.length })
          this.#pump()
          this.#fill()
          return
        }
        // What stands before the reading may be among them.
        const first = pieces.findIndex(({ start }) => start >= reading.start)
        if (first === -1 && !reading.open) {
          this.stop()
          return
        }
        this.#chunks = pieces
        this.#played = first === -1 ? pieces.length : first
        this.#remaining.begin(
          pieces.map(({ text }, index) => ({
            text,
            pause: this.#pauseBefore(index),
          }))
        )
        this.#update({
          // It may have been paused while it waited.
          status: this.#state.status === "paused" ? "paused" : "playing",
          pending: false,
          buffering: true,
          chunkIndex: this.#played,
          chunkCount: pieces.length,
          times: this.#times(),
          language: message.language,
          native: message.native,
        })
        this.#fill()
        return
      }
      case "audio":
        if (this.#generating === message.index) {
          this.#generating = null
        }
        this.#words.set(message.index, message.words)
        this.#audio.set(message.index, {
          samples: message.samples,
          sampleRate: message.sampleRate,
        })
        this.#remaining.hear(
          this.#voice(),
          this.#chunks[message.index]?.text ?? "",
          message.samples.length / message.sampleRate
        )
        this.#update({ times: this.#times() })
        this.#pump()
        this.#fill()
        return
      case "failed":
        this.stop()
        this.#update({ error: message.message })
        return
    }
  }

  #status(message: Extract<FromWorker, { type: "status" }>) {
    const reading =
      this.#state.status === "playing" || this.#state.status === "paused"
    const common = {
      setup: message.setup,
      megabytes: message.megabytes,
      loadProgress: message.progress,
    }
    switch (message.status) {
      case "idle":
      case "loading":
        this.#update({ ...common, status: message.status })
        return
      case "ready":
        // The voice of a reading that waited for it is ready before the
        // reading's chunks come.
        this.#update(
          reading
            ? common
            : { ...common, status: this.#state.pending ? "playing" : "ready" }
        )
        return
      case "error":
        this.#fail(message.message ?? "The voice could not be loaded.")
    }
  }

  /** The voice speaking, by a name of its own. */
  #voice(): string {
    const { setup } = this.#state
    return `${setup?.model}/${setup?.voice}`
  }

  /** What was read and what is left, for a reading whose end is known. */
  #times(): Times | null {
    const reading = this.#reading
    return reading === null || reading.next !== null || this.#state.sample
      ? null
      : this.#remaining.at(this.#played, this.#voice())
  }

  /** The seconds of listening already generated beyond the chunk heard. */
  #ahead(): number {
    let seconds = 0
    for (let i = this.#played + 1; this.#audio.has(i); i++) {
      const audio = this.#audio.get(i)!
      seconds += audio.samples.length / audio.sampleRate
    }
    return seconds / this.#state.speed
  }

  /** Asks for the next chunk not yet generated, while there is room ahead. */
  #fill() {
    if (this.#generating !== null) {
      return
    }
    let index = this.#played
    while (this.#audio.has(index)) {
      index++
    }
    if (index > this.#played + 1 && this.#ahead() >= AHEAD_SECONDS) {
      return
    }
    const chunk = this.#chunks[index]
    if (chunk === undefined) {
      this.#more()
      return
    }
    this.#generating = index
    this.#post({
      type: "generate",
      requestId: this.#session,
      index,
      text: chunk.text,
      language: chunk.language,
      runsOn: chunk.runsOn || this.#endsPart(index),
    })
  }

  /** Whether another part follows a chunk, as the next page of a document. */
  #endsPart(index: number): boolean {
    const next = this.#chunks[index + 1]
    return next === undefined
      ? this.#reading?.open === true
      : next.part !== this.#chunks[index]?.part
  }

  /**
   * Asks for the part after the last, once every chunk known is generated or
   * about to be. Its chunks join the reading's when they come.
   */
  #more() {
    const reading = this.#reading
    const last = reading?.parts.at(-1)
    if (
      reading === null ||
      last === undefined ||
      !reading.open ||
      reading.asking ||
      reading.next === null
    ) {
      return
    }
    reading.asking = true
    const session = this.#session
    const current = () => session === this.#session && reading === this.#reading
    void reading.next(last.base).then(
      (part) => {
        if (!current()) {
          return
        }
        if (part === null) {
          reading.open = false
          reading.asking = false
          if (this.#played >= this.#chunks.length) {
            this.#windDown()
          }
          return
        }
        reading.parts.push(part)
        reading.end = part.base + part.text.length
        this.#post({
          type: "read",
          requestId: session,
          part: reading.parts.length - 1,
          text: part.text,
          counted: 0,
          from: 0,
          to: part.text.length,
          preferences: this.#preferences,
        })
      },
      (error: unknown) => {
        if (current()) {
          this.stop()
          this.#update({
            error: error instanceof Error ? error.message : String(error),
          })
        }
      }
    )
  }

  /**
   * Ends the reading once its last words are heard. Audio let go of at the end
   * of its clock would lose them, still on their way out. The wait is silence
   * on that clock, so that a pause holds it and a step drops it.
   */
  #windDown() {
    const context = this.#context
    if (context === null) {
      return
    }
    const silence = context.createConstantSource()
    silence.offset.value = 0
    silence.connect(context.destination)
    silence.start()
    silence.stop(context.currentTime + this.#late(context) + LAST_WORDS)
    silence.addEventListener("ended", () => this.#finish(), {
      signal: this.#playback.signal,
    })
  }

  /** The reading ran to its end. */
  #finish() {
    this.stop()
    this.#update({ finished: true })
  }

  /** The pause before a chunk, by what the text has between it and the last. */
  #pauseBefore(index: number): number {
    const chunk = this.#chunks[index]
    const before = this.#chunks[index - 1]
    const part = this.#reading?.parts[chunk?.part ?? 0]
    if (chunk === undefined || before === undefined || part === undefined) {
      return 0
    }
    if (chunk.part !== before.part) {
      return pauseAcross(before.text)
    }
    return pauseBetween(
      part.text,
      { text: before.text, start: before.start - part.base },
      { text: chunk.text, start: chunk.start - part.base }
    )
  }

  /**
   * Hands the browser the audio that follows what it already has, up to a few
   * seconds ahead; the first piece from `offset` seconds into it.
   */
  #pump(offset = 0) {
    const context = this.#context
    if (context === null) {
      return
    }
    for (;;) {
      const last = this.#scheduled.at(-1)
      const index = last === undefined ? this.#played : last.index + 1
      const ahead = this.#nextStartTime - context.currentTime
      if (
        !this.#audio.has(index) ||
        (this.#scheduled.length >= 2 && ahead >= SCHEDULED_SECONDS) ||
        (last === undefined && !this.#enoughToStart(index))
      ) {
        break
      }
      this.#schedule(index, last === undefined ? offset : 0)
    }
    const buffering = this.#scheduled.length === 0
    if (buffering !== this.#state.buffering) {
      this.#update({ buffering })
    }
  }

  /** Whether enough is generated from a chunk on to start playing it. */
  #enoughToStart(index: number): boolean {
    if (index + 1 >= this.#chunks.length || this.#audio.has(index + 1)) {
      return true
    }
    const audio = this.#audio.get(index)!
    return (
      audio.samples.length / audio.sampleRate / this.#state.speed >=
      READY_SECONDS
    )
  }

  /** Schedules a chunk's audio from `offset` seconds into it, at the speed. */
  #schedule(index: number, offset: number) {
    const context = this.#context
    const audio = this.#audio.get(index)
    if (context === null || audio === undefined) {
      return
    }
    const { speed } = this.#state
    const from = Math.min(
      audio.samples.length,
      Math.round(offset * audio.sampleRate)
    )
    const { samples, placeAt } = stretch(
      audio.samples.subarray(from),
      speed,
      audio.sampleRate
    )
    // What follows a piece that plays on leaves its pause; what starts a
    // reading, or follows a wait for speech, starts at once.
    const follows = this.#nextStartTime > context.currentTime
    const at = follows
      ? this.#nextStartTime +
        (offset === 0 ? this.#pauseBefore(index) / speed : 0)
      : context.currentTime + START_LEAD
    const source = context.createBufferSource()
    // A chunk with nothing to say still takes its place, as a moment of
    // silence, so that it ends like any other.
    const buffer = context.createBuffer(
      1,
      Math.max(1, samples.length),
      audio.sampleRate
    )
    buffer.copyToChannel(samples, 0)
    source.buffer = buffer
    source.connect(context.destination)
    source.start(at)
    this.#nextStartTime = at + buffer.duration
    const scheduled: Scheduled = {
      index,
      source,
      at,
      offset,
      length: buffer.duration,
      placeAt,
    }
    this.#scheduled.push(scheduled)
    source.addEventListener(
      "ended",
      () => {
        this.#scheduled = this.#scheduled.filter((each) => each !== scheduled)
        this.#ended = scheduled
        this.#chunkEnded(index)
      },
      { signal: this.#playback.signal }
    )
  }

  #chunkEnded(index: number) {
    if (index + 1 >= this.#chunks.length && this.#reading?.open !== true) {
      this.#windDown()
      return
    }
    this.#played = index + 1
    // Audio far behind is not needed again.
    for (const kept of this.#audio.keys()) {
      if (kept < this.#played - KEPT_BEHIND) {
        this.#audio.delete(kept)
        this.#words.delete(kept)
      }
    }
    if (this.#played >= this.#chunks.length) {
      // The next part is on its way, or is asked for now.
      this.#update({ chunkIndex: this.#played, buffering: true })
      this.#fill()
      return
    }
    this.#update({ chunkIndex: this.#played, times: this.#times() })
    this.#pump()
    this.#fill()
  }

  /** Goes on from the start of another chunk of the reading. */
  #seek(index: number) {
    this.#unschedule()
    this.#ended = null
    this.#played = index
    this.#update({ chunkIndex: index, times: this.#times() })
    this.#pump()
    this.#fill()
    // Near the end of what is known, without waiting for its speech.
    if (index >= this.#chunks.length - NEAR_END) {
      this.#more()
    }
  }

  /** The voice could not be loaded, or the worker stopped. */
  #fail(error: string) {
    this.#reading = null
    this.#reset()
    void this.#context?.suspend()
    this.#update({
      status: "error",
      error,
      pending: false,
      loadProgress: null,
      chunkIndex: 0,
      chunkCount: 0,
      times: null,
      buffering: false,
    })
  }

  #post(message: ToWorker) {
    this.#speaker?.post(message)
  }

  #update(changes: Partial<PlayerState>) {
    this.#state = { ...this.#state, ...changes }
    for (const listener of this.#listeners) {
      listener()
    }
  }
}
