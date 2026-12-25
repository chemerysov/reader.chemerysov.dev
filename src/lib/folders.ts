// The folders of the library: what is in which, in what order, and under
// what name. The iOS app has the same rules (`Folders.swift`).

import { sorted } from "@/lib/sorted"

/** A folder, in another one or, with no `parent`, at the library's top. */
export type Folder = {
  id: number
  name: string
  parent: number | null
  created: number
}

const NAME_LENGTH = 80

const byName = new Intl.Collator(undefined, { numeric: true })

/** The folders directly in another, or at the top, by name. */
export function foldersIn(folders: Folder[], parent: number | null): Folder[] {
  return sorted(
    folders.filter((folder) => folder.parent === parent),
    (a, b) => byName.compare(a.name, b.name) || a.id - b.id
  )
}

/** The way to a folder from the top, itself last. */
export function pathTo(folders: Folder[], id: number | null): Folder[] {
  const path: Folder[] = []
  let at = folders.find((folder) => folder.id === id)
  while (at !== undefined && !path.includes(at)) {
    path.unshift(at)
    const { parent } = at
    at = folders.find((folder) => folder.id === parent)
  }
  return path
}

/** A folder and every folder in it, however deep; from the top, all. */
export function within(folders: Folder[], id: number | null): Set<number> {
  const found = new Set<number>()
  const add = (folder: number) => {
    if (!found.has(folder)) {
      found.add(folder)
      for (const each of folders) {
        if (each.parent === folder) {
          add(each.id)
        }
      }
    }
  }
  if (id === null) {
    return new Set(folders.map((folder) => folder.id))
  }
  add(id)
  return found
}

/** Every folder, each under the one it is in, with how deep it is. */
export function treeOf(
  folders: Folder[],
  parent: number | null = null,
  depth = 0
): { folder: Folder; depth: number }[] {
  const tree: { folder: Folder; depth: number }[] = []
  for (const folder of foldersIn(folders, parent)) {
    tree.push({ folder, depth }, ...treeOf(folders, folder.id, depth + 1))
  }
  return tree
}

/**
 * The name a folder gets where it is put: as given, or with a number after it
 * where another folder there, but for `self`, has that name.
 */
export function freeName(
  folders: Folder[],
  parent: number | null,
  given: string,
  self: number | null = null
): string {
  const name = given.replace(/\s+/g, " ").trim().slice(0, NAME_LENGTH).trim()
  const taken = new Set(
    folders
      .filter((folder) => folder.parent === parent && folder.id !== self)
      .map((folder) => folder.name.toLowerCase())
  )
  let free = name
  for (let i = 2; taken.has(free.toLowerCase()); i++) {
    free = `${name} ${i}`
  }
  return free
}

/** Whether a folder can be put there: not in itself, nor in one it holds. */
export function canMove(
  folders: Folder[],
  id: number,
  to: number | null
): boolean {
  return to === null || !within(folders, id).has(to)
}
