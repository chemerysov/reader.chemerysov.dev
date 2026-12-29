// The reading layer over a website open in the iOS app (`in-app.tsx`).

import { type RefObject, useEffect } from "react"

import { type ReadingHandle, ReadingLayer } from "@/components/reading-layer"
import type { Player } from "@/speech/speech-player"

import { useOnPage } from "./on-page"
import type { PageReads, PageText } from "./page-text"

/** What the app tells the page. */
export type Told = {
  reading: boolean
  following: boolean
  /** Whether the word and the sentence heard are lit up. */
  word: boolean
  sentence: boolean
  /** What of the page is read, by the app's settings. */
  reads: Partial<PageReads>
}

// The app's own controls lie over the page, and keep their taps themselves.
const NO_BAR = { current: null }

type SitePageProps = {
  page: PageText | null
  told: Told
  player: Pick<Player, "position">
  layer: RefObject<ReadingHandle | null>
  onStray: () => void
  onRead: (start: number) => void
}

export function SitePage({
  page,
  told: { reading, following, word, sentence },
  player,
  layer,
  onStray,
  onRead,
}: SitePageProps) {
  const { view, text, folds, onPage } = useOnPage(page)
  // What was opened to be read is closed once the reading is over.
  useEffect(() => {
    if (!reading) {
      folds?.close()
    }
    return () => folds?.close()
  }, [folds, reading])
  return (
    <ReadingLayer
      view={view}
      text={text}
      runsOf={() => page?.runs ?? []}
      onPage={onPage}
      player={player}
      shown={page !== null}
      reading={reading}
      following={following}
      lit={{ word, sentence }}
      onScrollAway={onStray}
      handle={layer}
      bar={NO_BAR}
      onRead={({ start }) => onRead(start)}
    />
  )
}
