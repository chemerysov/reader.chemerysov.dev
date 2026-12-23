import { Info as InfoIcon } from "lucide-react"
import type { ReactNode } from "react"

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"

/**
 * A mark beside a label that says more about it when pointed at, pressed or
 * focused, so that the page itself stays short.
 */
export function Info({
  about,
  children,
}: {
  /** What the note is about, for a screen reader. */
  about: string
  children: ReactNode
}) {
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={80}
        closeDelay={80}
        aria-label={`About ${about}`}
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground/70 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 aria-expanded:text-foreground"
      >
        <InfoIcon className="size-3.5" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        className="w-64 gap-2 text-xs/relaxed text-muted-foreground"
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}
