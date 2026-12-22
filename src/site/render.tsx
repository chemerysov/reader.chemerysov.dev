// The pages outside the app, each rendered to plain HTML when the site is
// built (`tools/pages.ts`): they need no script to be read.

import type { ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { Landing } from "./landing"
import { Legal } from "./legal"
import { NotFound } from "./not-found"
import { Voices } from "./voices"

const PAGES: Record<string, () => ReactElement> = {
  landing: Landing,
  voices: Voices,
  legal: Legal,
  "not-found": NotFound,
}

/** The HTML of the page named, as its `<!--page:name-->` mark asks. */
export function render(name: string): string {
  const Page = PAGES[name]
  if (Page === undefined) {
    throw new Error(`There is no page ${name}.`)
  }
  return renderToStaticMarkup(<Page />)
}
