// What the parts of the extension say to each other. The speech is made and
// played in one page out of sight (`offscreen.ts`); the page being read and
// the settings each hold a player that stands for it (`remote-player.ts`).

import type { Span } from "@/lib/segments"
import type { Settings } from "@/lib/settings-defaults"
import type { ModelId } from "@/speech/catalog"
import type { PlayerState, Position } from "@/speech/speech-player"

/** The name of the connection a page opens to the player. */
export const PLAYER_PORT = "reader-player"

export type ToPlayer =
  | { type: "read"; text: string; span: Span | null }
  | { type: "sample"; text: string }
  | { type: "pause" | "resume" | "stop" | "leave" }
  | { type: "step"; direction: 1 | -1 }
  | { type: "speed"; speed: number }
  /** Removes a model's files, or every model's. */
  | { type: "forget"; id: number; model: ModelId | null }
  /** Asks which models are kept. */
  | { type: "kept"; id: number }
  /** Changes some of the settings, or puts all of them back. */
  | { type: "change"; changes: Partial<Settings> }
  | { type: "reset" }

export type FromPlayer =
  /**
   * The player's state as this page is to see it: a reading that another
   * page asked for is not this page's.
   */
  | { type: "state"; state: PlayerState }
  /** What is being heard of this page's reading. */
  | { type: "position"; position: Position | null }
  | { type: "settings"; settings: Settings }
  | { type: "forgot"; id: number }
  | { type: "kept"; id: number; models: [ModelId, number][] }

/** What a page asks of the background script. */
export type ToBackground =
  /** Has the player's page opened, if it is not. */
  { type: "wake" } | { type: "licences" }

/** What the background script asks of a page, on a press of the button. */
export type ToPage = {
  type: "press"
  /** The toolbar button or its key, or Read selection in the page's menu. */
  what: "action" | "selection"
}

/**
 * Looks at why a connection closed, which Chrome records as an error of the
 * extension unless it is looked at: a page put aside for the Back button
 * closes its connection too.
 */
export const whyClosed = () => chrome.runtime?.lastError?.message
