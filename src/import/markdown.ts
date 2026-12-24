// What every format is made into: blocks of text, written out as the
// Markdown that Reader shows and reads.

export type Block =
  | { kind: "heading"; depth: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "list"; ordered: boolean; start: number; items: Block[][] }
  | { kind: "code"; text: string }
  /** Rows of cells; the first row is the head. */
  | { kind: "table"; rows: string[][] }
  | { kind: "rule" }

export type Style = {
  bold?: boolean
  italic?: boolean
  strike?: boolean
  code?: boolean
  /** Where a link leads. */
  href?: string | null
  /** For a picture: its address, as `Pictures` gives it. */
  picture?: string
}

const WHITE = /\s/u
// Unicode punctuation and symbols: what Markdown's rules for emphasis ask of
// the characters around a mark.
const MARK = /[\p{P}\p{S}]/u
// Punctuation by every parser's reckoning; a symbol outside ASCII is one to
// some parsers only.
const SURE_MARK = /[\p{P}!-/:-@[-`{-~]/u

const MARKS = /[\\*_`~[<&]/

/** A character that Markdown would read as a mark, made literal. */
function escaped(text: string): string {
  // Most text has none.
  if (!MARKS.test(text)) {
    return text
  }
  return (
    text
      .replace(/\\(?=[!-/:-@[-`{-~])/g, "\\\\")
      .replace(/[*`]/g, "\\$&")
      // An underscore inside a word marks nothing.
      .replace(/_/g, (mark, at: number, whole: string) =>
        /[\p{L}\p{N}]/u.test(whole[at - 1] ?? "") &&
        /[\p{L}\p{N}]/u.test(whole[at + 1] ?? "")
          ? mark
          : "\\_"
      )
      .replace(/~(?=~)|(?<=~)~/g, "\\~")
      .replace(/\[(?=[^\]]*\](?:[([:]))|\[(?=\^)/g, "\\[")
      .replace(/<(?=[a-zA-Z/!?])/g, "\\<")
      .replace(/&(?=#?\w+;)/g, "\\&")
  )
}

type Run = { text: string; style: Style }

const same = (a: Style, b: Style) =>
  Boolean(a.bold) === Boolean(b.bold) &&
  Boolean(a.italic) === Boolean(b.italic) &&
  Boolean(a.strike) === Boolean(b.strike) &&
  Boolean(a.code) === Boolean(b.code) &&
  (a.href ?? null) === (b.href ?? null)

function marks(style: Style): string {
  return `${style.strike === true ? "~~" : ""}${style.bold === true ? "**" : ""}${style.italic === true ? "*" : ""}`
}

// The marks that open a run are closed in the opposite order.
const CLOSING: Record<string, string> = {
  "": "",
  "*": "*",
  "**": "**",
  "***": "***",
  "~~": "~~",
  "~~*": "*~~",
  "~~**": "**~~",
  "~~***": "***~~",
}

const clear = (beside: string) =>
  beside === "" || WHITE.test(beside) || SURE_MARK.test(beside)

// Whether marks around `core` would be taken as emphasis, given what stands
// before and after them.
function wraps(before: string, core: string, after: string): boolean {
  const first = core[0] ?? ""
  const last = core.at(-1) ?? ""
  return (
    (!MARK.test(first) || clear(before.at(-1) ?? "")) &&
    (!MARK.test(last) || clear(after[0] ?? ""))
  )
}

function code(text: string): string {
  const longest = Math.max(
    0,
    ...(text.match(/`+/g) ?? []).map((ticks) => ticks.length)
  )
  const fence = "`".repeat(longest + 1)
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : ""
  return `${fence}${pad}${text}${pad}${fence}`
}

// Only links that lead somewhere outside the document are kept as links.
function target(href: string | null | undefined): string | null {
  if (href == null || !/^(?:https?:\/\/|mailto:)\S+$/i.test(href)) {
    return null
  }
  return href.replace(
    /[()\\<>]/g,
    (mark) => `%${mark.charCodeAt(0).toString(16)}`
  )
}

/** The words of a paragraph, a heading or a cell, with their styles. */
export class Inline {
  #runs: Run[] = []

  /** Adds text as it is to be read; white space is tidied at the end. */
  add(text: string, style: Style = {}) {
    if (text === "") {
      return
    }
    const last = this.#runs.at(-1)
    if (
      last !== undefined &&
      last.style.picture === undefined &&
      same(last.style, style)
    ) {
      last.text += text
    } else {
      this.#runs.push({ text, style: { ...style } })
    }
  }

  /** Ends the line. */
  break() {
    this.add("\n")
  }

  /** Adds a picture, with the words that describe it, if it has any. */
  picture(address: string, description: string, style: Style = {}) {
    this.#runs.push({
      text: description.replace(/\s+/g, " ").trim(),
      style: { href: style.href ?? null, picture: address },
    })
  }

  get empty(): boolean {
    return this.#runs.every(
      (run) => run.style.picture === undefined && run.text.trim() === ""
    )
  }

  /** Whether everything said so far is in bold, as a heading may be. */
  get bold(): boolean {
    return (
      !this.empty &&
      this.#runs.every(
        (run) => run.text.trim() === "" || run.style.bold === true
      )
    )
  }

  /** The words alone. */
  plain(): string {
    return tidy(
      this.#runs
        .map((run) => (run.style.picture === undefined ? run.text : ""))
        .join("")
    )
  }

  /** As Markdown. `only` leaves out styles a heading has no use for. */
  write(only: "all" | "plain" = "all"): string {
    // Each run as the white space around it and what is between.
    const parts: { lead: string; core: string; trail: string; style: Style }[] =
      []
    for (const run of this.#runs) {
      const { text } = run
      const core = text.trim()
      const lead = text.slice(0, text.length - text.trimStart().length)
      const trail = core === "" ? "" : text.slice(text.trimEnd().length)
      parts.push({
        lead,
        core,
        trail,
        style:
          only === "plain"
            ? {
                href: run.style.href ?? null,
                ...(run.style.picture !== undefined && {
                  picture: run.style.picture,
                }),
              }
            : run.style,
      })
    }
    let out = ""
    for (let index = 0; index < parts.length;) {
      // Runs of one link, which may differ in style, are written inside it.
      const href = target(parts[index]!.style.href)
      let end = index + 1
      if (href !== null) {
        while (end < parts.length && target(parts[end]!.style.href) === href) {
          end++
        }
      }
      const group = parts.slice(index, end)
      const lead = group[0]!.lead
      const trail = group.at(-1)!.trail
      group[0] = { ...group[0]!, lead: "" }
      group[group.length - 1] = { ...group.at(-1)!, trail: "" }
      out += lead
      const next = parts[end]
      const after =
        trail !== "" ? trail : next === undefined ? "" : next.lead + next.core
      const inner = this.#styled(
        group,
        href === null ? out : "",
        href === null ? after : ""
      )
      out +=
        href === null || inner === ""
          ? inner
          : inner === href ||
              `http://${inner}` === href ||
              `https://${inner}` === href
            ? inner
            : `[${inner.replace(/\]/g, "\\]")}](${href})`
      out += trail
      index = end
    }
    return tidy(out)
  }

  #styled(
    group: { lead: string; core: string; trail: string; style: Style }[],
    before: string,
    after: string
  ): string {
    let out = ""
    for (let index = 0; index < group.length; index++) {
      const part = group[index]!
      out += part.lead
      if (part.style.picture !== undefined) {
        out += `![${escaped(part.core.replace(/[[\]]/g, ""))}](${part.style.picture})`
      } else if (part.core !== "") {
        if (part.style.code === true) {
          out += code(part.core)
        } else {
          const core = escaped(part.core)
          const mark = marks(part.style)
          const following =
            part.trail +
            group
              .slice(index + 1)
              .map((later) => later.lead + later.core + later.trail)
              .join("")
          const prior = before + out
          const next = following !== "" ? following : after
          // Marks that would touch the marks of the run before are left out,
          // since the two would be read as one.
          const touches = /[*~]$/.test(prior) && !/\\[*~]$/.test(prior)
          out +=
            mark !== "" && !touches && wraps(prior, core, next)
              ? `${mark}${core}${CLOSING[mark] ?? mark}`
              : core
        }
      }
      out += part.trail
    }
    return out
  }
}

/** White space made single, and none around the ends of lines. */
export function tidy(text: string): string {
  return text
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim()
}

// What would make a line a heading, a quote, a list item, a rule or a table
// when it is none of them.
function line(text: string): string {
  return text
    .replace(/^(#{1,6})(?=\s|$)/, "\\$1")
    .replace(/^>/, "\\>")
    .replace(/^([-+])(?=\s|$)/, "\\$1")
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2")
    .replace(/^([-=_])(?=[-=_\s]*$)/, "\\$1")
    .replace(/^\|/, "\\|")
}

const lines = (text: string) => text.split("\n").map(line).join("\n")

function cell(text: string): string {
  return text.replace(/\n/g, " ").replace(/\|/g, "\\|")
}

function write(blocks: Block[], out: string[], item = false) {
  // Blocks stand a line apart, but for a list right under the words of the
  // item it is in.
  let before: Block["kind"] | null = null
  let now: Block["kind"] = "paragraph"
  const put = (text: string) => {
    if (out.length > 0 && !(item && now === "list" && before === "paragraph")) {
      out.push("")
    }
    out.push(...text.split("\n"))
    before = now
  }
  for (const block of blocks) {
    now = block.kind
    switch (block.kind) {
      case "heading":
        if (block.text !== "") {
          put(
            `${"#".repeat(Math.min(6, Math.max(1, block.depth)))} ${block.text.replace(/\n/g, " ").replace(/(#+)$/, "\\$1")}`
          )
        }
        break
      case "paragraph":
        if (block.text !== "") {
          put(lines(block.text))
        }
        break
      case "quote": {
        const inner: string[] = []
        write(block.blocks, inner)
        if (inner.length > 0) {
          put(inner.map((each) => (each === "" ? ">" : `> ${each}`)).join("\n"))
        }
        break
      }
      case "list": {
        let number = block.start
        const items: string[] = []
        for (const entry of block.items) {
          const inner: string[] = []
          write(entry, inner, true)
          if (inner.length === 0) {
            continue
          }
          const marker = block.ordered ? `${number++}. ` : "- "
          const pad = " ".repeat(marker.length)
          items.push(
            inner
              .map((each, index) =>
                index === 0
                  ? `${marker}${each}`
                  : each === ""
                    ? ""
                    : `${pad}${each}`
              )
              .join("\n")
          )
        }
        if (items.length > 0) {
          put(items.join("\n"))
        }
        break
      }
      case "code": {
        const longest = Math.max(
          2,
          ...(block.text.match(/`+/g) ?? []).map((ticks) => ticks.length)
        )
        const fence = "`".repeat(longest + 1)
        put(`${fence}\n${block.text.replace(/\n+$/, "")}\n${fence}`)
        break
      }
      case "table": {
        const width = Math.max(0, ...block.rows.map((row) => row.length))
        if (width === 0) {
          break
        }
        const row = (cells: string[]) =>
          `| ${Array.from({ length: width }, (_, at) => cell(cells[at] ?? "")).join(" | ")} |`
        put(
          [
            row(block.rows[0] ?? []),
            `|${" --- |".repeat(width)}`,
            ...block.rows.slice(1).map(row),
          ].join("\n")
        )
        break
      }
      case "rule":
        put("---")
        break
    }
  }
}

/** Blocks as Markdown. */
export function toMarkdown(blocks: Block[]): string {
  const out: string[] = []
  write(blocks, out)
  return out.join("\n")
}

/** The words of a block, for a title or a count. */
export function wordsOf(block: Block): string {
  switch (block.kind) {
    case "heading":
    case "paragraph":
    case "code":
      return block.text
    case "quote":
      return block.blocks.map(wordsOf).join(" ")
    case "list":
      return block.items.map((item) => item.map(wordsOf).join(" ")).join(" ")
    case "table":
      return block.rows.map((row) => row.join(" ")).join(" ")
    default:
      return ""
  }
}

/** Markdown's marks taken off a line of it, as a title is shown. */
export function unmarked(text: string): string {
  const linked = text.replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, "$1")
  let out = ""
  for (let at = 0; at < linked.length; at++) {
    const mark = linked[at]!
    if (mark === "\\" && /[!-/:-@[-`{-~]/.test(linked[at + 1] ?? "")) {
      out += linked[++at]
    } else if (!"*`~".includes(mark)) {
      out += mark
    }
  }
  return out.replace(/\s+/g, " ").trim()
}
