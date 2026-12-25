import type { Folder } from "@/lib/folders"
import type { Entry } from "@/lib/library"

/** A line of the library: a kept text, or a folder with how much is in it. */
export type Item =
  | { key: string; name: string; folder: Folder; count: number }
  | { key: string; name: string; entry: Entry }

/** The folder a line is in, or null at the library's top. */
export const parentOf = (item: Item): number | null =>
  "folder" in item ? item.folder.parent : (item.entry.folder ?? null)
