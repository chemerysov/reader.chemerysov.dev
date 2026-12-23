// What makes the speech a player plays, told what to read and heard from in
// the messages of `messages.ts`.

import type { FromWorker, ToWorker } from "./messages"

export type Speaker = {
  post: (message: ToWorker) => void
  end: () => void
}

/** Starts a speaker, given who hears its messages and that it has stopped. */
export type StartSpeaker = (
  hear: (message: FromWorker) => void,
  stopped: (error: string) => void
) => Speaker

/** The speech models, in a worker. */
export const startWorker: StartSpeaker = (hear, stopped) => {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  })
  worker.addEventListener("message", (event: MessageEvent<FromWorker>) =>
    hear(event.data)
  )
  // An error the worker did not catch.
  worker.addEventListener("error", (event) => stopped(event.message))
  return {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Worker.postMessage has no target origin.
    post: (message) => worker.postMessage(message),
    end: () => worker.terminate(),
  }
}
