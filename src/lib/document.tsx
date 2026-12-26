// The text as it is shown and read. Plain text is shown as it is; text
// written in Markdown is rendered. Either way each run of shown text that is
// read aloud is marked with where it starts in the spoken text (`data-at`), so
// that the reading, a click or a selection can be matched to the page.

import { Square, SquareCheck } from "lucide-react"
import type { Definition, Nodes, Root, RootContent, Table } from "mdast"
import { fromMarkdown, type Options } from "mdast-util-from-markdown"
import { gfmFromMarkdown } from "mdast-util-gfm"
import { gfm } from "micromark-extension-gfm"
import { Fragment, type ReactNode } from "react"

import { Picture } from "@/components/picture"

import { isNote } from "./notes"
import { pictureOf } from "./pictures"
import type { Settings } from "./settings"
import { afterCell, afterName, isHeaded, SAID } from "./tables"

/** What of a text is read beside its running text; all of it is shown. */
export type Said = Pick<
  Settings,
  "readFootnotes" | "readMarks" | "readPictures" | "readTables"
>

const ALL: Said = {
  readFootnotes: true,
  readMarks: true,
  readPictures: true,
  readTables: true,
}

export type TextDocument = {
  /** Whether the text was rendered as Markdown. */
  markdown: boolean
  /** The text read aloud: the text itself, or what Markdown shows of it. */
  spoken: string
  content: ReactNode
}

const PARSE = {
  // Indented lines stay text, as plain text often has them, and so does HTML,
  // which is shown as typed rather than run.
  extensions: [
    gfm(),
    { disable: { null: ["codeIndented", "htmlFlow", "htmlText"] } },
  ],
  mdastExtensions: [gfmFromMarkdown()],
} satisfies Options

// Kinds of node that only Markdown makes. Text with none of them is plain.
const MARKDOWN = new Set<Nodes["type"]>([
  "blockquote",
  "code",
  "definition",
  "delete",
  "emphasis",
  "footnoteDefinition",
  "footnoteReference",
  "heading",
  "image",
  "imageReference",
  "inlineCode",
  "linkReference",
  "strong",
  "table",
  "thematicBreak",
])

function isMarkdown(node: Nodes, source: string): boolean {
  if (
    MARKDOWN.has(node.type) ||
    // A web address in plain text is no sign of Markdown; [text](url) is.
    (node.type === "link" &&
      source[node.position?.start.offset ?? 0] === "[") ||
    // Nor is a paragraph that happens to start with a year and a full stop.
    (node.type === "list" &&
      (node.ordered !== true || node.children.length > 1 || node.start === 1))
  ) {
    return true
  }
  return (
    "children" in node &&
    node.children.some((child) => isMarkdown(child, source))
  )
}

/** The spoken text, built up as the Markdown is rendered. */
class Spoken {
  text = ""
  /** Where the text starts in the whole it is a part of. */
  #base: number
  /** What is shown meanwhile is not read. */
  #silent = false

  constructor(base: number) {
    this.#base = base
  }

  /** Shows a run of text that is read, marked with where it starts. */
  run(value: string, key: number): ReactNode {
    if (value === "") {
      return null
    }
    if (this.#silent) {
      return <Fragment key={key}>{value}</Fragment>
    }
    const at = this.#base + this.text.length
    this.text += value
    return (
      <span key={key} data-at={at}>
        {value}
      </span>
    )
  }

  /** Ends the line before a block, so that it is read as a sentence. */
  line() {
    if (!this.#silent && this.text !== "" && !this.text.endsWith("\n")) {
      this.text += "\n"
    }
  }

  /** Says words that are not shown, such as the name of a table's column. */
  say(value: string) {
    if (!this.#silent) {
      this.text += value
    }
  }

  /** Sets what comes next apart from what was said, within a line. */
  gap() {
    if (!this.#silent && this.text !== "" && !/\s$/.test(this.text)) {
      this.text += " "
    }
  }

  /** Shows what `make` renders without any of it being read. */
  unsaid<T>(make: () => T): T {
    const was = this.#silent
    this.#silent = true
    try {
      return make()
    } finally {
      this.#silent = was
    }
  }
}

type Context = {
  spoken: Spoken
  said: Said
  definitions: Map<string, Definition>
}

function collectDefinitions(node: Nodes, into: Map<string, Definition>) {
  if (node.type === "definition") {
    into.set(node.identifier, node)
  } else if ("children" in node) {
    for (const child of node.children) {
      collectDefinitions(child, into)
    }
  }
}

// Only links that leave the page safely are followed.
function safeUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    return ["http:", "https:", "mailto:"].includes(parsed.protocol)
      ? parsed.href
      : null
  } catch {
    return null
  }
}

function link(url: string, content: ReactNode, key: number): ReactNode {
  const href = safeUrl(url)
  return href === null ? (
    <Fragment key={key}>{content}</Fragment>
  ) : (
    <a
      key={key}
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-primary underline decoration-primary/40 underline-offset-[0.2em] hover:decoration-primary"
    >
      {content}
    </a>
  )
}

const HEADING = {
  1: "mt-[1.4em] mb-[0.5em] text-[1.6em] leading-[1.3] font-semibold tracking-tight",
  2: "mt-[1.4em] mb-[0.45em] text-[1.3em] leading-[1.35] font-semibold tracking-tight",
  3: "mt-[1.3em] mb-[0.4em] text-[1.1em] leading-[1.45] font-semibold",
  4: "mt-[1.25em] mb-[0.25em] font-semibold",
  5: "mt-[1.25em] mb-[0.25em] font-semibold",
  6: "mt-[1.25em] mb-[0.25em] font-semibold text-muted-foreground",
} as const

// Blocks are spaced in the text's own size, so that zooming keeps the look.
const BLOCK = "my-[1em] first:mt-0 last:mb-0"
const CELL =
  "border border-border px-[0.75em] py-[0.35em] align-top leading-[1.5]"
// A task's box, in the margin where a list's marker would be.
const TASK =
  "-ml-[1.4em] mr-[0.45em] inline-block size-[0.95em] align-[-0.15em]"
const ALIGN = { left: "text-left", center: "text-center", right: "text-right" }

/** The words of a node as they are shown, without their marks. */
function plain(node: Nodes): string {
  if (node.type === "text" || node.type === "inlineCode") {
    return node.value
  }
  if (node.type === "image" || node.type === "imageReference") {
    return node.alt ?? ""
  }
  return "children" in node ? node.children.map(plain).join("") : ""
}

// A table is read row by row, each cell after the name of its column where
// the first row names them; that row is then shown and not read.
function table(node: Table, key: number, context: Context): ReactNode {
  const { spoken } = context
  const texts = node.children.map((row) =>
    row.children.map((cell) => plain(cell).trim())
  )
  const names = isHeaded(texts) ? (texts[0] ?? []) : null
  const columns = Math.max(...texts.map((row) => row.length))
  const rows = node.children.map((row, index) => {
    const header = index === 0
    const silent = header && names !== null
    if (!silent) {
      spoken.line()
    }
    const Cell = header ? "th" : "td"
    const said = texts[index] ?? []
    const last = said.findLastIndex((text) => text !== "")
    return (
      <tr key={start(row, index)}>
        {row.children.map((cell, column) => {
          const align = node.align?.[column] ?? "left"
          const text = said[column] ?? ""
          const shown = () => render(cell.children, context)
          let content: ReactNode
          if (silent) {
            content = spoken.unsaid(shown)
          } else if (text === "") {
            content = shown()
          } else {
            const name = names?.[column] ?? ""
            spoken.gap()
            if (SAID.test(name)) {
              spoken.say(`${name}${afterName(name)} `)
            }
            content = shown()
            spoken.say(
              afterCell(text, {
                last: column === last,
                named: names !== null,
                columns,
              })
            )
          }
          return (
            <Cell
              key={start(cell, column)}
              className={`${CELL} ${ALIGN[align]} ${header ? "bg-muted/50 font-semibold" : ""}`}
            >
              {content}
            </Cell>
          )
        })}
      </tr>
    )
  })
  return (
    <div key={key} className={`${BLOCK} overflow-x-auto`}>
      <table className="border-collapse text-[0.95em]">
        <thead>{rows.slice(0, 1)}</thead>
        <tbody>{rows.slice(1)}</tbody>
      </table>
    </div>
  )
}

// The notes of a text, and other kinds the reader can switch off.
function isLeftOut(item: RootContent, said: Said): boolean {
  switch (item.type) {
    case "table":
      return !said.readTables
    case "footnoteDefinition":
      return !said.readFootnotes
    case "blockquote":
      return !said.readFootnotes && isNote(plain(item))
    default:
      return false
  }
}

function renderNode(
  item: RootContent,
  key: number,
  context: Context,
  tight = false
): ReactNode {
  const { spoken, said } = context
  if (isLeftOut(item, said)) {
    return spoken.unsaid(() =>
      renderNode(item, key, { ...context, said: ALL }, tight)
    )
  }
  // The words that describe a picture, shown under it or in its place.
  const describe = (words: string) =>
    said.readPictures
      ? spoken.run(words, 0)
      : spoken.unsaid(() => spoken.run(words, 0))
  switch (item.type) {
    case "paragraph": {
      spoken.line()
      // A picture that stands by itself, with the words that describe it
      // under it.
      const [only] = item.children
      const alone =
        item.children.length === 1 && only?.type === "image"
          ? pictureOf(only.url)
          : null
      if (alone !== null && only?.type === "image") {
        const described = only.alt ?? ""
        return (
          <figure key={key} className={`${BLOCK} flex flex-col items-start`}>
            <Picture {...alone} described={described} among={false} />
            {described !== "" && (
              <figcaption className="mt-[0.5em] text-[0.9em] text-muted-foreground italic">
                {describe(described)}
              </figcaption>
            )}
          </figure>
        )
      }
      const content = render(item.children, context)
      // In a tight list an item's text sits in it directly.
      return tight ? (
        <Fragment key={key}>{content}</Fragment>
      ) : (
        <p key={key} className={BLOCK}>
          {content}
        </p>
      )
    }
    case "heading": {
      spoken.line()
      const Heading = `h${item.depth}` as const
      return (
        <Heading key={key} className={`${HEADING[item.depth]} first:mt-0`}>
          {render(item.children, context)}
        </Heading>
      )
    }
    case "thematicBreak":
      spoken.line()
      return <hr key={key} className="my-[1.5em] border-border" />
    case "blockquote":
      spoken.line()
      return (
        <blockquote
          key={key}
          className={`${BLOCK} border-l-2 border-border pl-[1em] text-muted-foreground`}
        >
          {render(item.children, context)}
        </blockquote>
      )
    case "list": {
      spoken.line()
      const List = item.ordered === true ? "ol" : "ul"
      return (
        <List
          key={key}
          start={item.ordered === true ? (item.start ?? undefined) : undefined}
          className={`${BLOCK} pl-[1.5em] marker:text-muted-foreground ${item.ordered === true ? "list-decimal" : "list-disc"} [&_&]:my-[0.25em]`}
        >
          {item.children.map((entry, index) => {
            spoken.line()
            const task = typeof entry.checked === "boolean"
            return (
              <li
                key={start(entry, index)}
                className={`my-[0.25em] pl-[0.25em] ${task ? "list-none" : ""}`}
              >
                {task &&
                  (entry.checked === true ? (
                    <SquareCheck
                      aria-label="Done"
                      className={`${TASK} text-primary`}
                    />
                  ) : (
                    <Square
                      aria-label="Not done"
                      className={`${TASK} text-muted-foreground`}
                    />
                  ))}
                {entry.children.map((child, position) =>
                  renderNode(
                    child,
                    start(child, position),
                    context,
                    item.spread !== true
                  )
                )}
              </li>
            )
          })}
        </List>
      )
    }
    case "code":
      spoken.line()
      return (
        <pre
          key={key}
          className={`${BLOCK} overflow-x-auto rounded-lg bg-muted px-[1em] py-[0.75em] font-mono text-[0.875em] leading-[1.6] whitespace-pre-wrap`}
        >
          <code>{spoken.run(item.value, 0)}</code>
        </pre>
      )
    case "table":
      spoken.line()
      return table(item, key, context)
    case "footnoteDefinition":
      spoken.line()
      return (
        <div
          key={key}
          className="my-[0.5em] flex items-baseline gap-[0.5em] text-[0.9em] text-muted-foreground"
        >
          <span className="shrink-0">{item.label ?? item.identifier}.</span>
          <div>{render(item.children, context)}</div>
        </div>
      )
    case "definition":
    case "listItem":
    case "tableRow":
    case "tableCell":
      return null
    case "text":
    case "html":
      return spoken.run(item.value, key)
    case "emphasis":
      return (
        <em key={key} className="italic">
          {render(item.children, context)}
        </em>
      )
    case "strong":
      return (
        <strong key={key} className="font-semibold">
          {render(item.children, context)}
        </strong>
      )
    case "delete":
      return (
        <del key={key} className="line-through">
          {render(item.children, context)}
        </del>
      )
    case "inlineCode":
      return (
        <code
          key={key}
          className="rounded bg-muted px-[0.3em] py-[0.1em] font-mono text-[0.875em]"
        >
          {spoken.run(item.value, 0)}
        </code>
      )
    case "break":
      spoken.line()
      return <br key={key} />
    case "link":
      return link(item.url, render(item.children, context), key)
    case "linkReference": {
      const definition = context.definitions.get(item.identifier)
      const content = render(item.children, context)
      return definition === undefined ? (
        <Fragment key={key}>{content}</Fragment>
      ) : (
        link(definition.url, content, key)
      )
    }
    // Pictures are not fetched: the page asks nothing of other servers.
    // One that came with a book or a document is kept in this browser, and
    // shown from there.
    case "image":
    case "imageReference": {
      const kept = item.type === "image" ? pictureOf(item.url) : null
      const described = item.alt ?? ""
      return kept === null && described === "" ? null : (
        <Fragment key={key}>
          {kept !== null && <Picture {...kept} described={described} among />}
          {described !== "" && (
            <span className="text-muted-foreground italic">
              {kept !== null && " "}
              {describe(described)}
            </span>
          )}
        </Fragment>
      )
    }
    case "footnoteReference": {
      const label = item.label ?? item.identifier
      if (said.readMarks) {
        spoken.gap()
      }
      return (
        <sup key={key} className="text-[0.75em] text-muted-foreground">
          {said.readMarks ? spoken.run(label, 0) : label}
        </sup>
      )
    }
    default:
      return null
  }
}

// Keys from where each node starts in the source, which never changes order.
function start(item: Nodes, index: number): number {
  return item.position?.start.offset ?? index
}

function render(items: RootContent[], context: Context): ReactNode[] {
  return items.map((item, index) =>
    renderNode(item, start(item, index), context)
  )
}

function build(text: string, base: number, said: Said): TextDocument {
  const tree: Root = fromMarkdown(text, PARSE)
  if (!isMarkdown(tree, text)) {
    return {
      markdown: false,
      spoken: text,
      content: <span data-at={base}>{text}</span>,
    }
  }
  const definitions = new Map<string, Definition>()
  collectDefinitions(tree, definitions)
  const spoken = new Spoken(base)
  const content = render(tree.children, { spoken, said, definitions })
  return { markdown: true, spoken: spoken.text, content }
}

let last: {
  text: string
  base: number
  said: Said
  document: TextDocument
} | null = null

/** Whether two settings have the same of a text read. */
export const saysTheSame = (a: Said, b: Said) =>
  a.readFootnotes === b.readFootnotes &&
  a.readMarks === b.readMarks &&
  a.readPictures === b.readPictures &&
  a.readTables === b.readTables

/**
 * The text as it is shown and read; the last one is kept. `base` is where
 * the text starts in the whole it is a part of, as a section of a book
 * does: its runs are marked with their places in the whole. `said` is what
 * the reader has it read.
 */
export function toDocument(text: string, base = 0, said = ALL): TextDocument {
  if (
    last?.text !== text ||
    last.base !== base ||
    !saysTheSame(last.said, said)
  ) {
    last = { text, base, said, document: build(text, base, said) }
  }
  return last.document
}

/** What is read of a text, without keeping how it is shown. */
export const spokenOf = (text: string, said = ALL) =>
  build(text, 0, said).spoken
