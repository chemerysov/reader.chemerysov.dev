// The web app's importers as one script for the iOS app, which runs it in
// JavaScriptCore: `readerOpen` takes a file's bytes and name and answers in
// JSON, with what the file was opened as or why it could not be, and with
// the names of its pictures, each of which `readerPicture` then gives as
// bytes. The app gives `readerDecode`, which makes bytes into text.
import {
  type Host,
  ImportError,
  open,
  type Shown,
} from "../../src/import/index"

declare const readerDecode: Host["decode"]

// The pictures of the file opened last, until the app has taken them.
let pictures: Shown = {}

Object.assign(globalThis, {
  readerOpen(bytes: Uint8Array, name: string, longest?: number): string {
    pictures = {}
    try {
      const opened = open(bytes, name, { decode: readerDecode }, longest)
      if (opened.kind === "text" || opened.kind === "book") {
        ;({ pictures } = opened)
        return JSON.stringify({
          opened: { ...opened, pictures: Object.keys(pictures) },
        })
      }
      return JSON.stringify({ opened })
    } catch (error) {
      return JSON.stringify({
        problem: error instanceof ImportError ? error.message : null,
      })
    }
  },
  readerPicture(name: string): Uint8Array | null {
    const picture = pictures[name]
    // Bytes of its own, which the app reads whole.
    return picture === undefined ? null : new Uint8Array(picture.bytes)
  },
})
