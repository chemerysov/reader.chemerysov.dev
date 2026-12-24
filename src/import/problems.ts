// Why a file could not be opened, in words for the reader.

export const PROBLEMS = {
  locked:
    "This book is copy-protected by its seller, so only the seller's app can open it.",
  broken: "This file is damaged or incomplete.",
  empty: "This file has no text to read.",
  unknown: "Reader cannot open this kind of file.",
  spreadsheet: "Reader does not read spreadsheets.",
  pages:
    "Reader cannot open Pages documents. Export it from Pages as Word or PDF.",
  comic: "This file holds pictures only.",
  old: "Reader cannot open this older kind of file. Save it in a newer format.",
  password: "This file is protected by a password.",
} as const

export type Problem = keyof typeof PROBLEMS

export class ImportError extends Error {
  readonly problem: Problem

  constructor(problem: Problem) {
    super(PROBLEMS[problem])
    this.name = "ImportError"
    this.problem = problem
  }
}
