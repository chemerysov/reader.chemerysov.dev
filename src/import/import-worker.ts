// Opens files away from the page, which stays free while a long book is
// made into text.

import { type Host, ImportError, open, type Opened } from "./index"

export type ToImport = { id: number; bytes: ArrayBuffer; name: string }
export type FromImport =
  { id: number; opened: Opened } | { id: number; problem: string | null }

const host: Host = {
  decode(bytes, encoding, fatal) {
    try {
      return new TextDecoder(encoding, { fatal }).decode(bytes)
    } catch {
      return null
    }
  },
}

addEventListener("message", (event: MessageEvent<ToImport>) => {
  const { id, bytes, name } = event.data
  let answer: FromImport
  try {
    answer = { id, opened: open(new Uint8Array(bytes), name, host) }
  } catch (error) {
    // A file Reader has no words for is damaged, or read wrongly.
    answer = {
      id,
      problem: error instanceof ImportError ? error.message : null,
    }
  }
  postMessage(answer)
})
