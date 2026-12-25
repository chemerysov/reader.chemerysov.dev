import { expect, test } from "vitest"

import {
  canMove,
  type Folder,
  foldersIn,
  freeName,
  pathTo,
  treeOf,
  within,
} from "./folders"

const folder = (id: number, name: string, parent: number | null): Folder => ({
  id,
  name,
  parent,
  created: 0,
})

const folders = [
  folder(1, "Work", null),
  folder(2, "Novels", null),
  folder(3, "Part 10", 2),
  folder(4, "Part 2", 2),
  folder(5, "Drafts", 4),
]
const names = (found: Folder[]) => found.map((each) => each.name)

test("folders are listed by name, figures by their value", () => {
  expect(names(foldersIn(folders, null))).toEqual(["Novels", "Work"])
  expect(names(foldersIn(folders, 2))).toEqual(["Part 2", "Part 10"])
})

test("the way to a folder starts at the top", () => {
  expect(names(pathTo(folders, 5))).toEqual(["Novels", "Part 2", "Drafts"])
  expect(pathTo(folders, null)).toEqual([])
  expect(pathTo(folders, 99)).toEqual([])
  // Two folders each in the other, which nothing here makes, end it.
  expect(pathTo([folder(1, "A", 2), folder(2, "B", 1)], 1)).toHaveLength(2)
})

test("a folder holds what is in the folders in it", () => {
  expect(within(folders, 2)).toEqual(new Set([2, 3, 4, 5]))
  expect(within(folders, null).size).toBe(5)
  expect(treeOf(folders).map((each) => [each.folder.id, each.depth])).toEqual([
    [2, 0],
    [4, 1],
    [5, 2],
    [3, 1],
    [1, 0],
  ])
})

test("a name taken gets a number", () => {
  expect(freeName(folders, null, "  New   folder ")).toBe("New folder")
  expect(freeName(folders, null, "novels")).toBe("novels 2")
  expect(
    freeName([...folders, folder(6, "Novels 2", null)], null, "Novels")
  ).toBe("Novels 3")
  // Not taken elsewhere, nor by itself.
  expect(freeName(folders, 2, "Novels")).toBe("Novels")
  expect(freeName(folders, null, "Novels", 2)).toBe("Novels")
})

test("a folder is not put in itself", () => {
  expect(canMove(folders, 2, 2)).toBe(false)
  expect(canMove(folders, 2, 5)).toBe(false)
  expect(canMove(folders, 5, 1)).toBe(true)
  expect(canMove(folders, 5, null)).toBe(true)
})
