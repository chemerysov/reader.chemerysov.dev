// What a file the reader picked is, as Reader shows and keeps it.

import type { Section } from "@/import"
import { OpeningError, openDocument, picturesOf } from "@/import/opening"
import {
  keepBook,
  keepPdf,
  keepPictures,
  keepText,
  type PictureFiles,
} from "@/lib/library"
import { openPdf, type Pdf, PdfError } from "@/pdf/engine"
import { isPicture, pictureAsPdf } from "@/pdf/picture"
import { nameOfFile } from "@/pdf/title"

/** A file as it was read: a text, a book, or a PDF, which is open. */
export type Taken =
  | { kind: "text"; text: string; pictures: PictureFiles }
  | {
      kind: "book"
      title: string
      author: string | null
      sections: Section[]
      pictures: PictureFiles
    }
  | { kind: "pdf"; title: string; file: Blob; pdf: Pdf }

/** Whether a file is a PDF, by how it starts when its name does not say. */
async function isPdf(file: File): Promise<boolean> {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    return true
  }
  return (await file.slice(0, 5).text()) === "%PDF-"
}

/** Reads a file of any kind Reader opens. */
export async function takeFile(file: File): Promise<Taken> {
  // A PDF and a picture are known by their first bytes or their names;
  // anything else is made into text.
  let source: Blob = file
  if (!(await isPdf(file))) {
    const opened = isPicture(file) ? null : await openDocument(file)
    if (opened?.kind === "text") {
      return { kind: "text", text: opened.text, pictures: picturesOf(opened) }
    }
    if (opened?.kind === "book") {
      const { title, author, sections } = opened
      return {
        kind: "book",
        title,
        author,
        sections,
        pictures: picturesOf(opened),
      }
    }
    // A picture of a page is read as a scanned page is.
    if (opened === null || opened.kind === "picture") {
      source = await pictureAsPdf(file)
    }
  }
  const pdf = await openPdf(source)
  return {
    kind: "pdf",
    title: pdf.title ?? nameOfFile(file.name),
    file: source,
    pdf,
  }
}

/** Keeps what a file was read as in a folder of the library. */
export async function keepTaken(
  taken: Taken,
  folder: number | null
): Promise<number> {
  if (taken.kind === "text") {
    const id = await keepText(null, taken.text, folder)
    await keepPictures(id, taken.pictures)
    return id
  }
  return taken.kind === "book"
    ? keepBook(
        taken.title,
        taken.author,
        taken.sections,
        taken.pictures,
        folder
      )
    : keepPdf(taken.file, taken.title, taken.pdf.pages, folder)
}

/** Why a file could not be opened or kept, in words for the reader. */
export function problemOf(error: unknown): string {
  if (error instanceof PdfError || error instanceof OpeningError) {
    return error.message
  }
  return error instanceof Error && error.name === "QuotaExceededError"
    ? "The browser has no room left for this file."
    : "This file could not be opened."
}
