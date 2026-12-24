// Opens files away from the page, which stays free while a long book is
// made into text.

import type { FromImport, ToImport } from "./import-messages"
import { type Host, ImportError, open } from "./index"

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
  // Each picture goes to the page as bytes of its own, handed over rather
  // than copied; in the file's bytes it may be a part of something larger.
  const handed: ArrayBuffer[] = []
  try {
    const opened = open(new Uint8Array(bytes), name, host)
    if (opened.kind === "text" || opened.kind === "book") {
      for (const picture of Object.values(opened.pictures)) {
        const own = new Uint8Array(picture.bytes)
        picture.bytes = own
        handed.push(own.buffer)
      }
    }
    answer = { id, opened }
  } catch (error) {
    // A file Reader has no words for is damaged, or read wrongly.
    answer = {
      id,
      problem: error instanceof ImportError ? error.message : null,
    }
  }
  postMessage(answer, handed)
})
