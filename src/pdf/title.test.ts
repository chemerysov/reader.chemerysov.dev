import { describe, expect, it } from "vitest"

import { givenTitle, nameOfFile } from "./title"

describe("the title a PDF gives itself", () => {
  it("is kept where it says something", () => {
    for (const title of [
      "Selling Kits Abroad",
      "Introduction to Node.js",
      "Version 2.0 of the plan",
      "Annual Report 2025",
      "  Padded  ",
    ]) {
      expect(givenTitle(title)).toBe(title.trim())
    }
  })

  it("is dropped where a program wrote in a file's name, an address or nothing", () => {
    for (const title of [
      "preview.html",
      "report-final.docx",
      "Microsoft Word - report.docx",
      "slides.pptx",
      "Untitled",
      "untitled-3",
      "Untitled document",
      "Document1",
      "Presentation 2",
      "about:blank",
      "http://localhost:8011/app/",
      "localhost:6012/report",
      "127.0.0.1:5500/index",
      "file:///Users/someone/page",
      "/tmp/out",
      "C:\\Users\\someone\\out",
      "ab",
      "",
      null,
      42,
    ]) {
      expect(givenTitle(title)).toBe(null)
    }
  })

  it("gives way to the file's own name, without its ending", () => {
    expect(nameOfFile("market-selection-slides.pdf")).toBe(
      "market-selection-slides"
    )
    expect(nameOfFile("notes")).toBe("notes")
    expect(nameOfFile(".pdf")).toBe("Untitled")
  })
})
