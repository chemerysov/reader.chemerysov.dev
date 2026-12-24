// The pictures of a text or a book: how Markdown names one, and where the
// view of a text gets them from.

import { createContext } from "react"

/** Gives a picture of the open text by its name, or null if it is gone. */
export type PictureSource = (name: string) => Promise<Blob | null>

/** The pictures of the text that is shown. */
export const Pictures = createContext<PictureSource | null>(null)

/** What Markdown writes as a picture's address: its name and its size. */
export function pictureOf(
  url: string
): { name: string; width: number; height: number } | null {
  const found = /^picture:([\w.]+)#(\d+)x(\d+)$/.exec(url)
  return found === null
    ? null
    : {
        name: found[1]!,
        width: Number(found[2]),
        height: Number(found[3]),
      }
}
