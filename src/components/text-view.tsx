import { cn } from "cn"
import {
  type ComponentProps,
  type RefObject,
  type UIEvent,
  useMemo,
} from "react"

import { ReadingLayer } from "@/components/reading-layer"
import { plainText } from "@/lib/read-text"
import type { TextDocument } from "@/lib/document"

type TextViewProps = Omit<
  ComponentProps<typeof ReadingLayer>,
  "view" | "text" | "runsOf" | "onPage"
> & {
  /** The text as shown and read, while the view is shown. */
  textDocument: TextDocument | null
  className: string
  ref: RefObject<HTMLDivElement | null>
  onScroll: (event: UIEvent<HTMLElement>) => void
}

/** The text as a document, shown in place of the text field. */
export function TextView({
  textDocument,
  className,
  ref,
  onScroll,
  ...layer
}: TextViewProps) {
  const spoken = textDocument?.spoken
  const text = useMemo(
    () => (spoken === undefined ? null : plainText(spoken)),
    [spoken]
  )
  return (
    <>
      <div
        ref={ref}
        hidden={!layer.shown}
        // Focusable, so that the keyboard can scroll it.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A scrolling region is reached by the keyboard.
        tabIndex={0}
        aria-label="Text"
        aria-description="Click a sentence to read from it, or select text to read just that."
        onScroll={onScroll}
        className={cn(
          className,
          textDocument?.markdown === true
            ? "whitespace-pre-line"
            : "whitespace-pre-wrap"
        )}
      >
        {textDocument?.content}
      </div>
      <ReadingLayer view={ref} text={text} {...layer} />
    </>
  )
}
