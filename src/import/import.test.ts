import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { strToU8, zipSync } from "fflate"
import { describe, expect, it } from "vitest"

import { spokenOf, toDocument } from "@/lib/document"

import { type Host, ImportError, open } from "./index"
import { Inline, toMarkdown } from "./markdown"

// Made by `test/import-fixtures.mjs`. What each is opened as is kept beside
// them, in `expected/`, which the iOS app's tests read too.
const FIXTURES = "./test/fixtures/import"

const host: Host = {
  decode(bytes, encoding, fatal) {
    try {
      return new TextDecoder(encoding, { fatal }).decode(bytes)
    } catch {
      return null
    }
  },
}

/** A file as a text, without its name, which it is titled by. */
function textOf(name: string, file: Uint8Array): string {
  const opened = open(file, name, host)
  return opened.kind === "text" ? opened.text.replace(/^# .*\n+/, "") : ""
}

const files = readdirSync(FIXTURES).filter(
  (name) => name.includes(".") && name !== "lamp.png"
)
const read = (name: string) =>
  new Uint8Array(readFileSync(join(FIXTURES, name)))

// The words of a file alone, without what marks them.
function words(name: string): string {
  const opened = open(read(name), name, host)
  return opened.kind === "text"
    ? opened.text
        // Not its pictures, which some formats keep no description of.
        .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()
    : ""
}

const bytes = (text: string) => new TextEncoder().encode(text)

const chapter = (number: number) =>
  `Chapter ${number}\n\n${"A sentence of the chapter. ".repeat(40)}\n\n`

function written(add: (inline: Inline) => void): string {
  const inline = new Inline()
  add(inline)
  return inline.write()
}

describe("files of every kind", () => {
  for (const name of files.filter((each) => each !== "locked.epub")) {
    it(`${name} opens as a text`, async () => {
      const opened = open(read(name), name, host)
      expect(opened.kind).toBe("text")
      await expect(
        opened.kind === "text" ? `${opened.text}\n` : ""
      ).toMatchFileSnapshot(`../../${FIXTURES}/expected/${name}.md`)
    })
  }

  // Short enough to be a text; asked to be a book all the same.
  for (const name of ["lamp.epub", "lamp.mobi", "lamp.docx", "lamp.fb2"]) {
    it(`${name} opens as a book when it is long`, async () => {
      const opened = open(read(name), name, host, 300)
      expect(opened.kind).toBe("book")
      // Without the pictures' bytes, which another test looks at.
      await expect(
        `${JSON.stringify({ ...opened, pictures: undefined }, null, 2)}\n`
      ).toMatchFileSnapshot(`../../${FIXTURES}/expected/${name}.book.json`)
    })
  }

  it("a book's contents name its sections, also inside a file", () => {
    const opened = open(read("lamp.epub"), "lamp.epub", host, 300)
    expect(
      opened.kind === "book" &&
        opened.sections.map((section) => [section.title, section.depth])
    ).toEqual([
      // Its cover, which is a picture alone, is named as the book is.
      ["The Lamp Room", 0],
      ["The Lamp Room", 0],
      ["What she carried", 0],
      ["The table by the stair", 1],
      ["Другою мовою", 0],
    ])
  })

  it("what is shown and read of them has none of Markdown's marks", () => {
    for (const name of ["lamp.epub", "lamp.docx", "lamp.rtf", "lamp.odt"]) {
      const opened = open(read(name), name, host)
      const { spoken } = toDocument(opened.kind === "text" ? opened.text : "")
      expect(spoken).toContain("2 * 3 = 6")
      expect(spoken).toContain("[see page 4](not a link)")
      expect(spoken).toContain("climbed ninety-four steps to the lamp room")
      expect(spoken).not.toMatch(/\*\*|\\|^#|^[-|>]/m)
    }
  })

  it("notes are kept under their marks, after what points to them", () => {
    const NOTED = [
      "The stair was steep.[1] It was old.",
      "> [1] It was rebuilt in 1911.",
      "The end.",
    ].join("\n\n")

    const w =
      'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    const docx = zipSync({
      "word/document.xml": strToU8(
        `<w:document ${w}><w:body><w:p><w:r><w:t>The stair was steep.</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r><w:r><w:t xml:space="preserve"> It was old.</w:t></w:r></w:p><w:p><w:r><w:t>The end.</w:t></w:r></w:p></w:body></w:document>`
      ),
      "word/footnotes.xml": strToU8(
        `<w:footnotes ${w}><w:footnote w:type="separator" w:id="0"><w:p/></w:footnote><w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> It was rebuilt in 1911.</w:t></w:r></w:p></w:footnote></w:footnotes>`
      ),
    })
    expect(textOf("noted.docx", docx)).toBe(NOTED)

    const odt = zipSync({
      mimetype: strToU8("application/vnd.oasis.opendocument.text"),
      "content.xml": strToU8(
        `<office:document-content xmlns:office="o" xmlns:text="t"><office:body><office:text><text:p>The stair was steep.<text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>It was rebuilt in 1911.</text:p></text:note-body></text:note> It was old.</text:p><text:p>The end.</text:p></office:text></office:body></office:document-content>`
      ),
    })
    expect(textOf("noted.odt", odt)).toBe(NOTED)

    expect(
      textOf(
        "noted.rtf",
        strToU8(
          String.raw`{\rtf1\ansi \pard The stair was steep.{\super\chftn{\footnote\pard\plain{\super\chftn} It was rebuilt in 1911.}} It was old.\par \pard The end.\par}`
        )
      )
    ).toBe(NOTED)

    expect(
      textOf(
        "noted.html",
        strToU8(
          `<!doctype html><html><body><p>The stair was steep.<sup><a href="#fn1">1</a></sup> It was old.</p><aside role="doc-footnote" id="fn1"><p>1. It was rebuilt in 1911. <a href="#ref1">↩</a></p></aside><p>The end.</p></body></html>`
        )
      )
    ).toBe(NOTED)

    // What is read of them follows the settings.
    const all = { readMarks: true, readPictures: true, readTables: true }
    expect(spokenOf(NOTED, { ...all, readFootnotes: true })).toBe(
      "The stair was steep.[1] It was old.\n[1] It was rebuilt in 1911.\nThe end."
    )
    expect(spokenOf(NOTED, { ...all, readFootnotes: false })).toBe(
      "The stair was steep.[1] It was old.\nThe end."
    )
  })

  it("the name of a note that a button opens is kept with the note", () => {
    const opened = open(
      strToU8(
        `<!doctype html><html><body><p>He must stay.</p><p><span><button aria-expanded="false">Who argues this</button><span>The laws do.</span></span></p><button>Share</button><p>So says <button>Crito</button>, his friend.</p></body></html>`
      ),
      "page.html",
      host
    )
    expect(opened.kind === "text" && opened.text).toBe(
      "# page\n\nHe must stay.\n\nWho argues this\n\nThe laws do.\n\nSo says Crito, his friend."
    )
  })

  it("the pictures of a document are kept as they are in its file", () => {
    const picture = read("lamp.png")
    for (const name of [
      "source.html",
      "lamp.epub",
      "lamp.fb2",
      "lamp.docx",
      "lamp.odt",
      "lamp.rtf",
      "lamp.pptx",
      "lamp.odp",
      "lamp.mhtml",
      "lamp-textedit.webarchive",
    ]) {
      const opened = open(read(name), name, host)
      const pictures = opened.kind === "text" ? opened.pictures : {}
      expect(Object.keys(pictures), name).toEqual(["1.png"])
      expect(pictures["1.png"], name).toMatchObject({
        type: "image/png",
        width: 96,
        height: 64,
      })
      expect(opened.kind === "text" && opened.text, name).toContain(
        "](picture:1.png#96x64)"
      )
      // The same bytes, but where a program wrote the picture out anew.
      if (!["lamp.docx", "lamp.odt", "lamp.rtf", "lamp.odp"].includes(name)) {
        expect([...pictures["1.png"]!.bytes], name).toEqual([...picture])
      }
    }
  })

  it("a picture is told with the words that describe it, and a missing one is passed over", () => {
    const opened = open(read("lamp.epub"), "lamp.epub", host)
    const text = opened.kind === "text" ? opened.text : ""
    expect(text).toContain(
      "![The lighthouse, seen from the shore](picture:1.png#96x64)"
    )
    // The cover, a picture set in a drawing, is the same file kept once.
    expect(text.match(/picture:1\.png/g)).toHaveLength(2)
    expect(text).toContain("A missing picture is passed over.\n")
  })

  it("a Kindle book's pictures are records of the book", () => {
    const opened = open(read("lamp.mobi"), "lamp.mobi", host)
    expect(
      opened.kind === "text" &&
        Object.values(opened.pictures).map(
          ({ type, width, height }) => `${type} ${width}x${height}`
        )
    ).toContain("image/gif 96x64")
  })

  it("a locked book says so", () => {
    expect(() => open(read("locked.epub"), "locked.epub", host)).toThrow(
      new ImportError("locked")
    )
  })

  it("the same document says the same in every format it was saved in", () => {
    const html = words("source.html")
    for (const name of ["lamp.docx", "lamp.odt", "lamp.rtf", "lamp.mhtml"]) {
      expect(words(name)).toBe(html)
    }
  })
})

describe("what is not a document", () => {
  it("a PDF and a picture are told by their first bytes", () => {
    expect(open(bytes("%PDF-1.7\n"), "paper", host)).toEqual({ kind: "pdf" })
    expect(
      open(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]), "photo", host)
    ).toEqual({ kind: "picture" })
  })

  it("a file of something else is refused", () => {
    expect(() =>
      open(
        new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2]),
        "data.bin",
        host
      )
    ).toThrow(new ImportError("unknown"))
  })

  it("plain text and Markdown stay as they are", () => {
    const text = "# A title\n\nSome *words* here.\n"
    expect(open(bytes(text), "notes.md", host)).toEqual({
      kind: "text",
      text,
      pictures: {},
    })
  })

  it("long plain text is cut into sections at its chapters", () => {
    const opened = open(
      bytes([1, 2, 3].map(chapter).join("")),
      "novel.txt",
      host,
      1000
    )
    expect(
      opened.kind === "book" && opened.sections.map((section) => section.title)
    ).toEqual(["Chapter 1", "Chapter 2", "Chapter 3"])
  })
})

// A page as a browser saves it, and what Reader makes of it.
const page = (body: string) =>
  bytes(
    `<!doctype html><html lang="en"><head><title>A page | The Site</title></head><body>${body}</body></html>`
  )
const article = `<h1>A page</h1><p>${"The words of the article itself. ".repeat(12)}</p>`

function saved(body: string): string {
  const opened = open(page(body), "page.html", host)
  return opened.kind === "text" ? opened.text : ""
}

describe("a saved web page", () => {
  it("is read without what its site puts around the article", () => {
    const made = saved(
      `<header><nav><a href="/">Home</a></nav></header><main><article>${article}</article><aside>Read next</aside></main><footer>The site's footer</footer>`
    )
    expect(made).toMatch(/^# A page\n\nThe words of the article itself\./)
    expect(made).not.toMatch(/Home|Read next|footer/)
  })

  it("is read without its menus, which are lists of links", () => {
    const links = Array.from(
      { length: 8 },
      (_, at) => `<li><a href="/l${at}">Language ${at}</a></li>`
    ).join("")
    const made = saved(
      `<div><ul>${links}</ul></div>${article}<div class="share-buttons">Share this</div><span class="sr-only">Opens in a new tab</span>`
    )
    expect(made).not.toMatch(/Language|Share this|new tab/)
    expect(made).toContain("The words of the article itself.")
  })

  it("keeps a list of links that the article is mostly not", () => {
    expect(
      saved(
        `${article}<ul><li>Bread, from <a href="https://example.com/b">the baker</a> in the square</li><li>Milk</li></ul>`
      )
    ).toContain(
      "- Bread, from [the baker](https://example.com/b) in the square"
    )
  })
})

describe("Markdown as it is written", () => {
  it("keeps marks that are text from being read as Markdown", () => {
    expect(
      written((inline) => inline.add("2 * 3 and snake_case and _x_"))
    ).toBe("2 \\* 3 and snake_case and \\_x\\_")
    expect(
      toMarkdown([
        { kind: "paragraph", text: "1. not a list\n# not a heading" },
      ])
    ).toBe("1\\. not a list\n\\# not a heading")
  })

  it("leaves emphasis out where its marks would not be taken as marks", () => {
    expect(
      written((inline) => {
        inline.add("“Quoted,”", { italic: true })
        inline.add("she said")
      })
    ).toBe("“Quoted,”she said")
    expect(
      written((inline) => {
        inline.add("bold ", { bold: true })
        inline.add("text")
      })
    ).toBe("**bold** text")
  })

  it("keeps only links that lead out of the document", () => {
    expect(
      written((inline) => {
        inline.add("here", { href: "https://example.com/a(b)" })
        inline.add(" and ")
        inline.add("there", { href: "#note" })
      })
    ).toBe("[here](https://example.com/a%28b%29) and there")
  })
})
