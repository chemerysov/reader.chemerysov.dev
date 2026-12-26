import { type RefObject, useEffect, useMemo, useState } from "react"

import { sorted } from "@/lib/sorted"
import { copied, kept, type Picked, type Printed } from "@/pdf/printed"

/** The words laid over a page, and where its selection is painted. */
type Layer = {
  scale: number
  words: { piece: Printed; span: HTMLElement }[]
  /** Each word and the space after it, by the order they stand in. */
  order: Map<Node, number>
  paint: HTMLElement
}

type Point = { x: number; y: number }

/** A place among the words: the page, the word or space, and the letter. */
type Place = [page: number, order: number, letter: number]

const isBefore = (a: Place, b: Place) => {
  const at = a.findIndex((each, i) => each !== b[i])
  return at !== -1 && a[at]! < b[at]!
}

/** The pages with words on them, and what is selected of them. */
class Selected {
  readonly #layers = new Map<number, Layer>()

  lay(page: number, layer: Layer) {
    this.#layers.set(page, layer)
  }

  // The place of an end of the selection, which may fall beside the words.
  #place(view: HTMLElement, node: Node, offset: number): Place {
    const element = node instanceof Element ? node : node.parentElement
    const page = element?.closest<HTMLElement>("[data-page]")
    if (element != null && page != null && view.contains(page)) {
      const at = Number(page.dataset["page"])
      const layer = this.#layers.get(at)
      const order = layer?.order.get(element)
      if (order !== undefined) {
        const letters = element.textContent.length
        return [at, order, node === element && offset > 0 ? letters : offset]
      }
      // Between two words, or beside them all.
      const next = node.childNodes[offset]
      const following = next === undefined ? undefined : layer?.order.get(next)
      return [at, following ?? (offset === 0 ? 0 : Infinity), 0]
    }
    const next = node.childNodes[offset]
    if (next instanceof HTMLElement && next.dataset["page"] !== undefined) {
      return [Number(next.dataset["page"]), 0, 0]
    }
    const isAbove =
      (view.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING) >
        0 || offset === 0
    return [isAbove ? -1 : Infinity, 0, 0]
  }

  /** The words selected, in order, or none for a selection elsewhere. */
  picked(view: HTMLElement): Picked[] {
    const selection = window.getSelection()
    if (
      selection === null ||
      selection.rangeCount === 0 ||
      selection.isCollapsed
    ) {
      return []
    }
    const range = selection.getRangeAt(0)
    if (!range.intersectsNode(view)) {
      return []
    }
    const start = this.#place(view, range.startContainer, range.startOffset)
    const end = this.#place(view, range.endContainer, range.endOffset)
    const picked: Picked[] = []
    const pages = sorted(this.#layers.keys(), (a, b) => a - b)
    for (const page of pages) {
      if (page < start[0] || page > end[0]) {
        continue
      }
      this.#layers.get(page)!.words.forEach(({ piece }, index) => {
        const order = index * 2
        const { length } = piece.word.text
        if (
          isBefore(start, [page, order, length]) &&
          isBefore([page, order, 0], end)
        ) {
          const isFirst = start[0] === page && start[1] === order
          const isLast = end[0] === page && end[1] === order
          picked.push({
            page,
            piece,
            from: isFirst ? start[2] : 0,
            to: isLast ? end[2] : length,
          })
        }
      })
    }
    return picked
  }

  /** The end of the word nearest a point of the screen that is on none. */
  #beside(point: Point): { node: Text; offset: number } | null {
    const element = document.elementFromPoint(point.x, point.y)
    const page = element?.closest<HTMLElement>("[data-page]")
    const layer = this.#layers.get(Number(page?.dataset["page"] ?? -1))
    if (
      element == null ||
      page == null ||
      layer?.order.has(element) !== false
    ) {
      return null
    }
    const box = page.getBoundingClientRect()
    const x = (point.x - box.left) / layer.scale
    const y = (point.y - box.top) / layer.scale
    let nearest: Layer["words"][number] | null = null
    let least = Infinity
    for (const each of layer.words) {
      const { word } = each.piece
      const dx = Math.max(word.x - x, 0, x - (word.x + word.w))
      const dy = Math.max(word.y - y, 0, y - (word.y + word.h))
      if (!each.piece.echo && dx + dy * 4 < least) {
        least = dx + dy * 4
        nearest = each
      }
    }
    const node = nearest?.span.firstChild
    if (nearest === null || !(node instanceof Text)) {
      return null
    }
    const { word } = nearest.piece
    const isPast =
      y > word.y + word.h || (y >= word.y && x > word.x + word.w / 2)
    return { node, offset: isPast ? node.length : 0 }
  }

  /**
   * Takes the ends of a selection being dragged to the words nearest to where
   * the mouse was pressed and where it is, when that is on the white of a
   * page. The words stand each on its own there, and a browser takes the end
   * to whichever comes first, often far from the pointer.
   */
  mend(view: HTMLElement, pressed: Point, pointer: Point) {
    const selection = window.getSelection()
    if (
      selection?.anchorNode == null ||
      selection.focusNode === null ||
      !view.contains(selection.anchorNode)
    ) {
      return
    }
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
    const from = this.#beside(pressed) ?? {
      node: anchorNode,
      offset: anchorOffset,
    }
    const to = this.#beside(pointer) ?? { node: focusNode, offset: focusOffset }
    if (
      from.node !== anchorNode ||
      from.offset !== anchorOffset ||
      to.node !== focusNode ||
      to.offset !== focusOffset
    ) {
      selection.setBaseAndExtent(from.node, from.offset, to.node, to.offset)
    }
  }

  /** Selects the word under a finger, and no more. */
  selectWord(point: Point) {
    const element = document.elementFromPoint(point.x, point.y)
    const node = element?.firstChild
    if (element?.textContent.trim() !== "" && node instanceof Text) {
      for (const { order } of this.#layers.values()) {
        if (order.has(element!)) {
          window.getSelection()?.setBaseAndExtent(node, 0, node, node.length)
        }
      }
    }
  }

  /** Paints each line of what is selected as one stretch. */
  paint(picked: readonly Picked[], widthOf: (text: string) => number) {
    const boxes = new Map<number, HTMLElement[]>()
    const lines = stretchesOf(kept(picked), widthOf)
    lines.forEach((line, index) => {
      const next = lines[index + 1]
      // Down to the next line of the same text, with no white between them.
      const joins =
        next !== undefined &&
        next.page === line.page &&
        next.part === line.part &&
        next.top > line.top &&
        next.top - line.bottom < (line.bottom - line.top) * 0.6
      const { scale } = this.#layers.get(line.page)!
      const box = document.createElement("div")
      box.style.left = `${line.left * scale - 1}px`
      box.style.top = `${line.top * scale}px`
      box.style.width = `${(line.right - line.left) * scale + 2}px`
      box.style.height = `${((joins ? Math.max(next.top, line.bottom) : line.bottom) - line.top) * scale}px`
      const inPage = boxes.get(line.page)
      if (inPage === undefined) {
        boxes.set(line.page, [box])
      } else {
        inPage.push(box)
      }
    })
    for (const [page, layer] of this.#layers) {
      const painted = boxes.get(page) ?? []
      if (painted.length > 0 || layer.paint.childElementCount > 0) {
        layer.paint.replaceChildren(...painted)
      }
    }
  }
}

type Stretch = {
  page: number
  /** The block or the cell of a table it is in. */
  part: string
  left: number
  right: number
  top: number
  bottom: number
}

/** How far across the page a letter of a word is. */
const placeOf = (
  { piece: { word } }: Picked,
  letters: number,
  widthOf: (text: string) => number
) =>
  letters === 0
    ? word.x
    : word.x +
      (word.w * widthOf(word.text.slice(0, letters))) / widthOf(word.text)

/** What is selected of each line, in the page's own units. */
function stretchesOf(
  picked: readonly Picked[],
  widthOf: (text: string) => number
): Stretch[] {
  const lines = new Map<string, Picked[]>()
  for (const each of picked) {
    const key = `${each.page}:${each.piece.line}`
    const line = lines.get(key)
    if (line === undefined) {
      lines.set(key, [each])
    } else {
      line.push(each)
    }
  }
  return Array.from(lines.values(), (words) => {
    const [first] = words
    const { block, cell } = first!.piece
    // A raised mark stands above its line and does not make it taller.
    const flat = words.filter(({ piece }) => piece.word.raised !== true)
    const tall = (flat.length > 0 ? flat : words).map(({ piece }) => piece.word)
    const top = Math.min(...tall.map((word) => word.y))
    const bottom = Math.max(...tall.map((word) => word.y + word.h))
    return {
      page: first!.page,
      part: `${block}:${cell?.row ?? ""}:${cell?.column ?? ""}`,
      left: Math.min(...words.map((each) => placeOf(each, each.from, widthOf))),
      right: Math.max(...words.map((each) => placeOf(each, each.to, widthOf))),
      top: top - (bottom - top) * 0.06,
      bottom: bottom + (bottom - top) * 0.06,
    }
  })
}

/**
 * What a selection of a PDF's words shows and copies. The browser would paint
 * each word apart, one over the edge of another, and copy the lines without
 * anything between them.
 */
export function usePdfSelection(
  ref: RefObject<HTMLElement | null>,
  shown: boolean,
  widthOf: (text: string) => number
) {
  const selected = useMemo(() => new Selected(), [])
  // The pages a selection reaches over, whose words stay while it does.
  const [reach, setReach] = useState<{ from: number; to: number } | null>(null)
  useEffect(() => {
    if (!shown) {
      return undefined
    }
    let frame = 0
    // Where a mouse was pressed on the words, and where it is, held down.
    let held: { pressed: Point; pointer: Point } | null = null
    // Where a finger was put down with nothing selected. Safari takes the
    // words laid over a page for one another's halves, and selects from far
    // before the one pressed.
    let touched: Point | null = null
    const press = (event: PointerEvent) => {
      const point = { x: event.clientX, y: event.clientY }
      touched =
        event.pointerType === "touch" &&
        window.getSelection()?.isCollapsed !== false
          ? point
          : null
      held =
        event.pointerType === "mouse" &&
        event.button === 0 &&
        !event.shiftKey &&
        event.target instanceof Node &&
        ref.current?.contains(event.target) === true
          ? { pressed: point, pointer: point }
          : null
    }
    const drag = (event: PointerEvent) => {
      if (held !== null) {
        held.pointer = { x: event.clientX, y: event.clientY }
      }
    }
    // Safari sets the selection once more as the mouse is let go.
    const release = () => {
      const last = held
      requestAnimationFrame(() => {
        update()
        if (held === last) {
          held = null
        }
      })
    }
    const update = () => {
      frame = 0
      const view = ref.current
      if (view === null) {
        return
      }
      if (held !== null && window.getSelection()?.isCollapsed === false) {
        selected.mend(view, held.pressed, held.pointer)
      }

      const picked = selected.picked(view)
      selected.paint(picked, widthOf)
      const from = picked[0]?.page
      const to = picked.at(-1)?.page
      setReach((before) =>
        from === undefined || to === undefined
          ? null
          : before?.from === from && before.to === to
            ? before
            : { from, to }
      )
    }
    // Once the finger is lifted, since Safari sets the selection until then;
    // a finger that moved has chosen for itself.
    const lift = (event: TouchEvent) => {
      const point = touched
      const at = event.changedTouches[0]
      touched = null
      if (
        point === null ||
        at === undefined ||
        Math.hypot(at.clientX - point.x, at.clientY - point.y) > 10
      ) {
        return
      }
      setTimeout(() => {
        if (window.getSelection()?.isCollapsed === false) {
          selected.selectWord(point)
        }
      }, 50)
    }
    const change = () => {
      frame ||= requestAnimationFrame(update)
    }
    const copy = (event: ClipboardEvent) => {
      const view = ref.current
      const text = view === null ? "" : copied(selected.picked(view))
      if (text !== "" && event.clipboardData !== null) {
        event.clipboardData.setData("text/plain", text)
        event.preventDefault()
      }
    }
    document.addEventListener("selectionchange", change)
    document.addEventListener("copy", copy)
    document.addEventListener("pointerdown", press)
    document.addEventListener("pointermove", drag)
    document.addEventListener("pointerup", release)
    document.addEventListener("touchend", lift, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener("selectionchange", change)
      document.removeEventListener("copy", copy)
      document.removeEventListener("pointerdown", press)
      document.removeEventListener("pointermove", drag)
      document.removeEventListener("pointerup", release)
      document.removeEventListener("touchend", lift)
    }
  }, [shown, ref, selected, widthOf])
  return { selected, reach }
}

export type { Selected }
