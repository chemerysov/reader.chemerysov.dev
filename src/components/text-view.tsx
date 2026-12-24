import { cn } from "cn"
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  type UIEvent,
  useMemo,
} from "react"

import { ReadingLayer } from "@/components/reading-layer"
import { plainText, type ReadText } from "@/lib/read-text"
import type { TextDocument } from "@/lib/document"

type TextViewProps = Omit<
  ComponentProps<typeof ReadingLayer>,
  "view" | "text" | "runsOf" | "onPage"
> & {
  /** The text as shown and read, while the view is shown. */
  textDocument: TextDocument | null
  /** Given when the text shown is a part of a longer one, as a section of
   *  a book is: the whole, which the places on the page are places in. */
  whole?: ReadText | undefined
  /** Shown under the text, and not read. */
  after?: ReactNode
  className: string
  ref: RefObject<HTMLDivElement | null>
  onScroll: (event: UIEvent<HTMLElement>) => void
}

/** The text as a document, shown in place of the text field. */
export function TextView({
  textDocument,
  whole,
  after,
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
        {after}
      </div>
      <ReadingLayer view={ref} text={whole ?? text} {...layer} />
    </>
  )
}
