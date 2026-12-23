import { handheld } from "@/lib/device"
import type { Span } from "@/lib/segments"

import { type Device, type ModelId, voiceFor } from "./catalog"
import type { Chunk } from "./chunks"
import { forgetModels, type Setup } from "./files"
import type { Language } from "./languages"
import type { FromWorker, Preferences, ToWorker } from "./messages"
import { pauseBetween } from "./pauses"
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
  /** Index of the chunk being spoken. */
  chunkIndex: number
  chunkCount: number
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
// Chunks kept after they are heard, for stepping back.
const KEPT_BEHIND = 3

// Audio that starts now is started a moment later, so that its first sound is
// never cut off, as a slow device could do to audio meant to start at once.
const START_LEAD = 0.05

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
  speed: number
}

type Reading = {
  text: string
  /** Where the reading starts in the text. */
  start: number
  /** Where the reading ends in the text. */
  end: number
}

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
  #chunks: Chunk[] = []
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
   * if it is not loaded. Call from a user gesture.
   */
  read(text: string, span?: Span) {
    this.#begin(text, span, false)
  }

  /** Reads a few words as a sample of the voice now chosen. */
  sample(text: string) {
    this.#begin(text, undefined, true)
  }

  /** `anew` generates the speech again, as a change of voice needs. */
  #begin(text: string, span: Span | undefined, sample: boolean, anew = false) {
    // A sentence of the reading under way is gone to, not started over.
    const reading = this.#reading
    if (
      !anew &&
      reading !== null &&
      span !== undefined &&
      !sample &&
      reading.text === text &&
      reading.end === span.end &&
      this.#state.status === "playing"
    ) {
      const index = this.#chunks.findIndex(
        (chunk) => chunk.start === span.start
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
      text,
      start: span?.start ?? 0,
      end: span?.end ?? text.length,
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
      error: null,
      sample,
      finished: false,
    })
    this.#post({
      type: "read",
      requestId: this.#session,
      text,
      from: span?.start ?? 0,
      to: span?.end ?? text.length,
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
    const context = this.#context
    const current = this.#scheduled[0]
    // Back within the first moments of a sentence goes to the one before;
    // later, to its own start.
    const begun =
      context !== null && current?.index === this.#played
        ? current.offset + (context.currentTime - current.at) * current.speed
        : 0
    const to = this.#played + (direction === -1 && begun > 1.5 ? 0 : direction)
    if (to >= this.#chunks.length) {
      this.stop()
    } else {
      this.#seek(Math.max(0, to))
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
      Math.max(0, context.currentTime - current.at) * current.speed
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
      if (was.model === now.model && was.voice === now.voice) {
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
    if (reading !== null) {
      this.#begin(
        reading.text,
        {
          start: this.#chunks[this.#played]?.start ?? reading.start,
          end: reading.end,
        },
        this.#state.sample,
        true
      )
    }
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
    // The audio clock runs ahead of the speaker by the time audio takes to
    // get out, which can be a fifth of a second with wireless headphones. A
    // browser reports none for a moment after a pause; the last it gave
    // stands until it gives another.
    if (context.outputLatency > 0) {
      this.#latency = context.outputLatency
    }
    const heard =
      context.currentTime - this.#latency - (context.baseLatency || 0)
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
      playing.offset + Math.max(0, heard - playing.at) * playing.speed
    // The word last begun, which stays through the pause after it.
    const words = this.#words.get(playing.index) ?? []
    const word = words.findLast((each) => each.from <= time) ?? null
    return { chunk, word }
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
      case "chunks":
        if (message.chunks.length === 0) {
          this.stop()
          return
        }
        this.#chunks = message.chunks
        this.#update({
          status: "playing",
          pending: false,
          buffering: true,
          chunkIndex: 0,
          chunkCount: message.chunks.length,
          language: message.language,
          native: message.native,
        })
        this.#fill()
        return
      case "audio":
        if (this.#generating === message.index) {
          this.#generating = null
        }
        this.#words.set(message.index, message.words)
        this.#audio.set(message.index, {
          samples: message.samples,
          sampleRate: message.sampleRate,
        })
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
    const chunk = this.#chunks[index]
    if (
      chunk === undefined ||
      (index > this.#played + 1 && this.#ahead() >= AHEAD_SECONDS)
    ) {
      return
    }
    this.#generating = index
    this.#post({
      type: "generate",
      requestId: this.#session,
      index,
      text: chunk.text,
      language: chunk.language,
    })
  }

  /** The pause before a chunk, by what the text has between it and the last. */
  #pauseBefore(index: number): number {
    const chunk = this.#chunks[index]
    const before = this.#chunks[index - 1]
    const text = this.#reading?.text
    if (chunk === undefined || before === undefined || text === undefined) {
      return 0
    }
    return pauseBetween(text, before, chunk)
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
    const samples = stretch(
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
      speed,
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
    this.#played = index + 1
    // Audio far behind is not needed again.
    for (const kept of this.#audio.keys()) {
      if (kept < this.#played - KEPT_BEHIND) {
        this.#audio.delete(kept)
        this.#words.delete(kept)
      }
    }
    if (this.#played >= this.#chunks.length) {
      this.stop()
      this.#update({ finished: true })
      return
    }
    this.#update({ chunkIndex: this.#played })
    this.#pump()
    this.#fill()
  }

  /** Goes on from the start of another chunk of the reading. */
  #seek(index: number) {
    this.#unschedule()
    this.#ended = null
    this.#played = index
    this.#update({ chunkIndex: index })
    this.#pump()
    this.#fill()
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
