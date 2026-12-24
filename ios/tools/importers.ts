// The web app's importers as one script for the iOS app, which runs it in
// JavaScriptCore: `readerOpen` takes a file's bytes and name and answers in
// JSON, with what the file was opened as or why it could not be. The app
// gives `readerDecode`, which makes bytes into text.
import { type Host, ImportError, open } from "../../src/import/index"

declare const readerDecode: Host["decode"]

Object.assign(globalThis, {
  readerOpen(bytes: Uint8Array, name: string, longest?: number): string {
    try {
      return JSON.stringify({
        opened: open(bytes, name, { decode: readerDecode }, longest),
      })
    } catch (error) {
      return JSON.stringify({
        problem: error instanceof ImportError ? error.message : null,
      })
    }
  },
})
