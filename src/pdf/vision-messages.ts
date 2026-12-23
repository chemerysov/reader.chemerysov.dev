// Messages between the page and the worker that runs the page models.

import type { Region, Word } from "./types"

export type ToVision =
  /** Asks for the parts of the page in a picture. */
  | { type: "regions"; id: number; picture: ImageBitmap }
  /** Asks for the words printed in a picture. */
  | { type: "recognise"; id: number; picture: ImageBitmap; handheld: boolean }

export type FromVision =
  /** A model is being fetched; `progress` is from 0 to 1 once known. */
  | { type: "loading"; progress: number | null }
  | { type: "loaded" }
  /** Places are in shares of the picture's size. */
  | { type: "regions"; id: number; regions: Region[] }
  | { type: "words"; id: number; words: Word[] }
  | { type: "failed"; id: number; message: string }
