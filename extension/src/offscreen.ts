// The page out of sight that makes the speech and plays it: Reader's own
// player and its worker, one for every tab. A page that reads connects to it
// and is told the player's state, what is being heard, and the settings.

import { settings } from "@/lib/settings"
import type { PlayerState } from "@/speech/speech-player"
import { sharedPlayer } from "@/speech/use-speech-player"

import {
  type FromPlayer,
  PLAYER_PORT,
  type ToPlayer,
  whyClosed,
} from "./protocol"

type Port = chrome.runtime.Port

// How often what is being heard is looked at, in milliseconds: well under
// the time a page takes to draw.
const LOOK = 10
// The page closes itself after this long with nothing heard, which frees the
// memory the model takes; the next reading opens it again.
const IDLE = 10 * 60 * 1000

const player = sharedPlayer()
const ports = new Set<Port>()
// The page whose reading, or sample, the player holds.
let owner: Port | null = null

const post = (port: Port, message: FromPlayer) => {
  try {
    port.postMessage(message)
  } catch {
    // The page has gone; its disconnection follows.
  }
}

const isReading = ({ status }: PlayerState) =>
  status === "playing" || status === "paused"

/** The state as a page sees it: only its own reading is a reading. */
function stateFor(port: Port): PlayerState {
  const state = player.getSnapshot()
  return port === owner || (!isReading(state) && !state.pending)
    ? state
    : {
        ...state,
        status: isReading(state) ? "ready" : state.status,
        pending: false,
        buffering: false,
        chunkIndex: 0,
        chunkCount: 0,
        times: null,
        sample: false,
        finished: false,
      }
}

function handle(port: Port, message: ToPlayer) {
  switch (message.type) {
    case "read":
      owner = port
      player.read(message.text, message.span ?? undefined)
      return
    case "sample":
      owner = port
      player.sample(message.text)
      return
    case "speed":
      player.setSpeed(message.speed)
      return
    case "forget":
      void player
        .forget(message.model ?? undefined)
        .then(() => post(port, { type: "forgot", id: message.id }))
      return
    case "kept":
      void player
        .kept()
        .then((models) =>
          post(port, { type: "kept", id: message.id, models: [...models] })
        )
      return
    case "change":
      settings.set(message.changes)
      return
    case "reset":
      settings.reset()
      return
  }
  // The rest is for the page whose reading it is.
  if (port !== owner) {
    return
  }
  switch (message.type) {
    case "pause":
      player.pause()
      return
    case "resume":
      player.resume()
      return
    case "stop":
      player.stop()
      return
    case "leave":
      player.leave()
      return
    case "step":
      player.step(message.direction)
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PLAYER_PORT) {
    return
  }
  ports.add(port)
  post(port, { type: "settings", settings: settings.get() })
  post(port, { type: "state", state: stateFor(port) })
  port.onMessage.addListener((message: ToPlayer) => handle(port, message))
  port.onDisconnect.addListener(() => {
    whyClosed()
    ports.delete(port)
    // A tab closed, or gone to another page, is no longer read.
    if (port === owner) {
      owner = null
      player.stop()
    }
  })
})

// Told once the player is done with what it is at: a reading begun anew, as
// after a change of voice, is stopped for an instant, which a page would take
// for its end.
let telling = false
player.subscribe(() => {
  if (telling) {
    return
  }
  telling = true
  queueMicrotask(() => {
    telling = false
    for (const port of ports) {
      post(port, { type: "state", state: stateFor(port) })
    }
  })
})

settings.subscribe(() => {
  for (const port of ports) {
    post(port, { type: "settings", settings: settings.get() })
  }
})

// What is being heard, told to the page that is read whenever it changes.
let told = ""
let heard = Date.now()
setInterval(() => {
  const state = player.getSnapshot()
  if (state.status === "playing") {
    heard = Date.now()
  } else if (Date.now() - heard > IDLE) {
    window.close()
    return
  }
  const position = isReading(state) ? player.position() : null
  const key =
    position === null
      ? ""
      : `${position.chunk.start}:${position.word?.start ?? ""}`
  if (key !== told) {
    told = key
    if (owner !== null) {
      post(owner, { type: "position", position })
    }
  }
}, LOOK)
