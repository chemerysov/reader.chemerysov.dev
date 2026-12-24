// Opens a file the reader picked, in a worker started when the first file
// needs it.

import type { Opened } from "./index"
import type { FromImport, ToImport } from "./import-messages"

/** Why a file could not be opened, in words for the reader. */
export class OpeningError extends Error {}

const UNREADABLE = "This file could not be opened."

let worker: Worker | null = null
let count = 0
const asked = new Map<
  number,
  { resolve: (opened: Opened) => void; reject: (error: Error) => void }
>()

function started(): Worker {
  if (worker === null) {
    worker = new Worker(new URL("./import-worker.ts", import.meta.url), {
      type: "module",
    })
    worker.addEventListener("message", (event: MessageEvent<FromImport>) => {
      const answer = event.data
      const waiting = asked.get(answer.id)
      asked.delete(answer.id)
      if ("opened" in answer) {
        waiting?.resolve(answer.opened)
      } else {
        waiting?.reject(new OpeningError(answer.problem ?? UNREADABLE))
      }
    })
    worker.addEventListener("error", () => {
      for (const { reject } of asked.values()) {
        reject(new OpeningError(UNREADABLE))
      }
      asked.clear()
      worker?.terminate()
      worker = null
    })
  }
  return worker
}

/** The pictures of what was opened, as files, by their names. */
export function picturesOf(opened: Opened): Map<string, Blob> {
  const files = new Map<string, Blob>()
  if (opened.kind === "text" || opened.kind === "book") {
    for (const [name, picture] of Object.entries(opened.pictures)) {
      // The worker hands each over as bytes of its own.
      const { buffer, byteOffset, byteLength } = picture.bytes
      if (buffer instanceof ArrayBuffer) {
        files.set(
          name,
          new Blob([new Uint8Array(buffer, byteOffset, byteLength)], {
            type: picture.type,
          })
        )
      }
    }
  }
  return files
}

/** What a file is, and for a document its text or its sections. */
export async function openDocument(file: File): Promise<Opened> {
  const bytes = await file.arrayBuffer()
  return new Promise((resolve, reject) => {
    const id = ++count
    asked.set(id, { resolve, reject })
    started().postMessage({ id, bytes, name: file.name } satisfies ToImport, [
      bytes,
    ])
  })
}
