// What the reading layer needs to know of a page of another site, in the
// browser extension (`page-reading.tsx`) and in the iOS app (`in-app.tsx`).

import { useMemo } from "react"

import type { OnPage } from "@/components/reading-layer"
import { plainText } from "@/lib/read-text"

import { Unfolding } from "./folded"
import { covered, type PageText, scrollerOf } from "./page-text"
import { Turning } from "./slides"

export function useOnPage(page: PageText | null) {
  const view = useMemo(() => ({ current: page?.root ?? null }), [page])
  const text = useMemo(
    () => (page === null ? null : plainText(page.spoken)),
    [page]
  )
  const folds = useMemo(
    () => (page === null ? null : new Unfolding(page.folds)),
    [page]
  )
  const onPage = useMemo<OnPage>(() => {
    const scroller = page === null ? null : scrollerOf(page.article)
    return {
      covered,
      foreign: true,
      reveal: (start, end) => folds?.show(start, end),
      ...(page !== null &&
        scroller !== null && {
          scroller: () => scroller,
          slides: new Turning(page.slides, scroller),
        }),
    }
  }, [page, folds])
  return { view, text, folds, onPage }
}
