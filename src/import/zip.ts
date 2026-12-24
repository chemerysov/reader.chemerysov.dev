// A zip archive, which most formats of documents are: its files are
// unpacked one at a time, as they are asked for.

import { unzipSync } from "fflate"

// No part of a document that is read is larger than this.
const LARGEST = 256 * 1024 * 1024

export class Archive {
  readonly names: string[] = []
  #bytes: Uint8Array

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes
    unzipSync(bytes, {
      filter: (file) => {
        this.names.push(file.name)
        return false
      },
    })
  }

  has(name: string): boolean {
    return this.names.includes(name)
  }

  /** A file of the archive, or null if it has none of that name. */
  read(name: string): Uint8Array | null {
    const wanted = this.has(name)
      ? name
      : this.names.find((each) => each.toLowerCase() === name.toLowerCase())
    if (wanted === undefined) {
      return null
    }
    const found = unzipSync(this.#bytes, {
      filter: (file) => file.name === wanted && file.originalSize <= LARGEST,
    })
    return found[wanted] ?? null
  }
}

/** A path named from another file of the archive, as a link names it. */
export function resolve(from: string, href: string): string {
  let path = href.replace(/[#?].*$/, "")
  try {
    path = decodeURIComponent(path)
  } catch {
    // Kept as written.
  }
  const parts = path.startsWith("/") ? [] : from.split("/").slice(0, -1)
  for (const part of path.split("/")) {
    if (part === "..") {
      parts.pop()
    } else if (part !== "." && part !== "") {
      parts.push(part)
    }
  }
  return parts.join("/")
}

/** What follows the `#` of a link. */
export function fragmentOf(href: string): string | null {
  const at = href.indexOf("#")
  if (at === -1) {
    return null
  }
  try {
    return decodeURIComponent(href.slice(at + 1))
  } catch {
    return href.slice(at + 1)
  }
}
