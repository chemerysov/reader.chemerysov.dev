import { useEffect, useState } from "react"

import type { ModelId } from "./catalog"
import { keptModels } from "./files"
import type { Player, PlayerState } from "./speech-player"

/**
 * The voices this browser keeps, counted on arrival, when a download has
 * ended and after each removal.
 */
export function useKeptModels(
  player: Pick<Player, "forget">,
  state: PlayerState
) {
  const [kept, setKept] = useState<Map<ModelId, number> | null>(null)
  const { status } = state
  useEffect(() => {
    if (status !== "loading") {
      void keptModels().then(setKept)
    }
  }, [status])

  async function forget(model?: ModelId) {
    await player.forget(model)
    setKept(await keptModels())
  }
  return { kept, forget }
}
