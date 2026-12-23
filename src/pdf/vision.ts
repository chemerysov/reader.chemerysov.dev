// The models that read the pages of a PDF, as the app asks them: in a worker
// started when a page first needs one, and gone again when their files are
// removed.

import { useSyncExternalStore } from "react"

import { handheld } from "@/lib/device"
import type { PageLayout } from "@/lib/settings"

import type { Vision } from "./document"
import { forgetPageModels } from "./models"
import type { Region, Word } from "./types"
import type { FromVision, ToVision } from "./vision-messages"

export type VisionState = {
  /** A model is being fetched. */
  status: "idle" | "loading"
  /** How much of it has come, from 0 to 1, once that is known. */
  progress: number | null
  /** Why the last page could not be read by the models, if it could not. */
  error: string | null
}

let state: VisionState = { status: "idle", progress: null, error: null }
const listeners = new Set<() => void>()

function update(changes: Partial<VisionState>) {
  state = { ...state, ...changes }
  for (const listener of listeners) {
    listener()
  }
}

type Asked = {
  regions?: (found: Region[]) => void
  words?: (found: Word[]) => void
  reject: (error: Error) => void
}

let worker: Worker | null = null
let asked = new Map<number, Asked>()
let count = 0

function fail(message: string) {
  for (const { reject } of asked.values()) {
    reject(new Error(message))
  }
  asked = new Map()
  worker?.terminate()
  worker = null
  update({ status: "idle", progress: null, error: message })
}

function started(): Worker {
  if (worker === null) {
    worker = new Worker(new URL("./vision-worker.ts", import.meta.url), {
      type: "module",
    })
    worker.addEventListener("message", (event: MessageEvent<FromVision>) => {
      const message = event.data
      switch (message.type) {
        case "loading":
          update({ status: "loading", progress: message.progress, error: null })
          return
        case "loaded":
          update({ status: "idle", progress: null })
          return
        case "failed":
          asked.get(message.id)?.reject(new Error(message.message))
          update({ error: message.message })
          break
        case "regions":
          asked.get(message.id)?.regions?.(message.regions)
          update({ error: null })
          break
        case "words":
          asked.get(message.id)?.words?.(message.words)
          update({ error: null })
          break
      }
      asked.delete(message.id)
    })
    // An error the worker did not catch: the next page starts another.
    worker.addEventListener("error", (event) =>
      fail(event.message || "The page models stopped.")
    )
  }
  return worker
}

function send(message: ToVision) {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Worker.postMessage has no target origin.
  started().postMessage(message, [message.picture])
}

export const vision: Vision = {
  regions: (picture) =>
    new Promise((regions, reject) => {
      const id = ++count
      asked.set(id, { regions, reject })
      send({ type: "regions", id, picture })
    }),
  recognise: (picture) =>
    new Promise((words, reject) => {
      const id = ++count
      asked.set(id, { words, reject })
      send({ type: "recognise", id, picture, handheld })
    }),
}

/** Removes the page models from this browser, and from memory. */
export async function forgetVision() {
  fail("The page models were removed.")
  update({ error: null })
  await forgetPageModels()
}

export function useVision(): VisionState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state
  )
}

/**
 * Whether the layout model tells the parts of a page. Left to the device, a
 * computer runs it and a phone, which has not the memory for it beside a
 * voice, goes by geometry.
 */
export const usesLayoutModel = (setting: PageLayout): boolean =>
  setting === "model" || (setting === "auto" && !handheld)
