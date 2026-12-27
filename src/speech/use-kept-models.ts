import { useEffect, useState } from "react"

import type { ModelId } from "./catalog"
import type { Player, PlayerState } from "./speech-player"

/**
 * The voices this browser keeps, counted on arrival, when a download has
 * ended and after each removal.
 */
export function useKeptModels(
  player: Pick<Player, "forget" | "kept">,
  state: PlayerState
) {
  const [kept, setKept] = useState<Map<ModelId, number> | null>(null)
  const { status } = state
  useEffect(() => {
    if (status !== "loading") {
      void player.kept().then(setKept)
    }
  }, [player, status])

  async function forget(model?: ModelId) {
    await player.forget(model)
    setKept(await player.kept())
  }
  return { kept, forget }
}
