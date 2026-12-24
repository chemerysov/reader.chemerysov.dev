// HTML and XML as a tree of elements, which the formats are read from.

import { Parser } from "htmlparser2"

export type Element = {
  name: string
  attributes: Record<string, string>
  children: Node[]
}

export type Node = Element | string

/**
 * Reads markup into a tree under a root named "#root". "xhtml" is HTML in
 * which an element may close itself, as in a book; "xml" keeps names as they
 * are written, prefixes included.
 */
export function parse(source: string, mode: "html" | "xhtml" | "xml"): Element {
  const root: Element = { name: "#root", attributes: {}, children: [] }
  const open: Element[] = [root]
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        const element: Element = { name, attributes, children: [] }
        open.at(-1)!.children.push(element)
        open.push(element)
      },
      ontext(text) {
        const { children } = open.at(-1)!
        const last = children.at(-1)
        if (typeof last === "string") {
          children[children.length - 1] = last + text
        } else {
          children.push(text)
        }
      },
      onclosetag() {
        if (open.length > 1) {
          open.pop()
        }
      },
    },
    mode === "xml"
      ? { xmlMode: true }
      : { recognizeSelfClosing: mode === "xhtml", recognizeCDATA: true }
  )
  parser.write(source)
  parser.end()
  return root
}

export const isElement = (node: Node): node is Element =>
  typeof node !== "string"

/** A name without its prefix. */
export const local = (name: string) => name.slice(name.indexOf(":") + 1)

/** The elements directly under one, of a name if it is given. */
export function childrenOf(element: Element, name?: string): Element[] {
  return element.children.filter(
    (child): child is Element =>
      isElement(child) && (name === undefined || child.name === name)
  )
}

export const childOf = (element: Element, name: string) =>
  childrenOf(element, name)[0]

/** Every element under one that passes, in document order. */
export function findAll(
  element: Element,
  passes: (found: Element) => boolean,
  into: Element[] = []
): Element[] {
  for (const child of element.children) {
    if (isElement(child)) {
      if (passes(child)) {
        into.push(child)
      }
      findAll(child, passes, into)
    }
  }
  return into
}

export function find(
  element: Element,
  passes: (found: Element) => boolean
): Element | undefined {
  for (const child of element.children) {
    if (isElement(child)) {
      if (passes(child)) {
        return child
      }
      const within = find(child, passes)
      if (within !== undefined) {
        return within
      }
    }
  }
  return undefined
}

export const named =
  (...names: string[]) =>
  (element: Element) =>
    names.includes(element.name)

/** All the text under a node. */
export function textOf(node: Node): string {
  if (typeof node === "string") {
    return node
  }
  let text = ""
  for (const child of node.children) {
    text += textOf(child)
  }
  return text
}
