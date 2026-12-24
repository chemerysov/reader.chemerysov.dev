// Lists as word processors keep them: paragraphs in a row, each with a
// level, made into lists inside lists.

import type { Block } from "./markdown"

export type Item = { level: number; ordered: boolean; blocks: Block[] }

export function nested(items: Item[]): Block[] {
  const out: Block[] = []
  const level = Math.min(...items.map((item) => item.level))
  let list: Extract<Block, { kind: "list" }> | null = null
  for (let at = 0; at < items.length;) {
    const item = items[at]!
    // Deeper items belong to the item before them.
    let end = at + 1
    while (end < items.length && items[end]!.level > level) {
      end++
    }
    const deeper =
      item.level > level ? items.slice(at, end) : items.slice(at + 1, end)
    const blocks =
      item.level > level
        ? nested(deeper)
        : [...item.blocks, ...(deeper.length > 0 ? nested(deeper) : [])]
    if (list === null || list.ordered !== item.ordered) {
      list = { kind: "list", ordered: item.ordered, start: 1, items: [] }
      out.push(list)
    }
    list.items.push(blocks)
    at = end
  }
  return out
}
