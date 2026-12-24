// What the page and the import worker say to each other.

import type { Opened } from "./index"

export type ToImport = { id: number; bytes: ArrayBuffer; name: string }
export type FromImport =
  { id: number; opened: Opened } | { id: number; problem: string | null }
