import { cn } from "cn"
import { useContext, useEffect, useRef, useState } from "react"

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Pictures } from "@/lib/pictures"

// The longer side a picture is drawn at in the text, in pixels: more than a
// column of text shows, on a screen of twice the pixels. Shown large, it is
// drawn as it is, up to what a canvas can safely hold.
const LONGEST = 1800
const LONGEST_LARGE = 4096
// A picture no taller than this, in pixels, sits in its line, as a sign or
// a formula set as a picture does.
const IN_LINE = 48
// Drawn this far before it comes into sight, and let go this far after.
const AHEAD = "1200px"

// Draws a picture on a canvas, no longer than `longest` on its longer side.
async function draw(
  canvas: HTMLCanvasElement,
  blob: Blob | null,
  longest: number,
  wanted: () => boolean
): Promise<boolean> {
  const bitmap =
    blob === null ? null : await createImageBitmap(blob).catch(() => null)
  if (bitmap === null) {
    return false
  }
  let drawn = false
  if (wanted()) {
    const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext("2d")
    if (context !== null) {
      // White under a picture that is clear in places, as the page it was
      // made for is.
      context.fillStyle = "#fff"
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      // Said on the element, for a check to wait for.
      canvas.dataset["drawn"] = ""
      drawn = true
    }
  }
  bitmap.close()
  return drawn
}

type PictureProps = {
  name: string
  width: number
  height: number
  /** What it shows, in words, for whoever cannot see it. */
  described: string
  /** It stands among words, not by itself. */
  among: boolean
}

/**
 * A picture of a book or a document, drawn on a canvas from the copy kept in
 * this browser: nothing is fetched, and the page's content policy, which
 * allows no pictures but its own, stays as it is. It keeps its place before
 * it is drawn, and only pictures near the part in sight are held drawn. A
 * press shows it large.
 */
export function Picture({
  name,
  width,
  height,
  described,
  among,
}: PictureProps) {
  const source = useContext(Pictures)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [large, setLarge] = useState(false)

  useEffect(() => {
    const element = canvas.current
    if (element === null || source === null) {
      return undefined
    }
    let wanted = true
    let near = false
    let drawn = false
    const observer = new IntersectionObserver(
      (entries) => {
        near = entries.some((entry) => entry.isIntersecting)
        if (near && !drawn) {
          void source(name)
            .then((blob) => draw(element, blob, LONGEST, () => wanted && near))
            .then((done) => {
              drawn = done
            })
        } else if (!near && drawn) {
          // Its place stays; what was drawn is let go.
          element.width = 0
          element.height = 0
          delete element.dataset["drawn"]
          drawn = false
        }
      },
      { rootMargin: AHEAD }
    )
    observer.observe(element)
    return () => {
      wanted = false
      observer.disconnect()
    }
  }, [name, source])

  const inLine = among && height <= IN_LINE
  const label = described === "" ? "Picture" : described
  return (
    <>
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- Shown large for a closer look; the keyboard has the browser's own zoom. */}
      <canvas
        ref={canvas}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- A canvas, since the content policy allows no pictures but the page's own.
        role="img"
        aria-label={label}
        data-picture={name}
        onClick={() => setLarge(true)}
        className={cn(
          "max-w-full cursor-zoom-in rounded-[0.2em] bg-white",
          inLine ? "inline-block align-middle" : "block"
        )}
        // Set through the CSSOM, which the content policy allows.
        style={{
          width: `${width}px`,
          aspectRatio: `${width} / ${height}`,
        }}
      />
      <Dialog open={large} onOpenChange={setLarge}>
        <DialogContent className="w-auto max-w-[calc(100%-1rem)] gap-0 p-1.5 pt-10 sm:max-w-[calc(100%-2rem)]">
          <DialogTitle className="sr-only">{label}</DialogTitle>
          {large && <Large name={name} label={label} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

// The picture as large as it is, in a frame that scrolls where the window is
// smaller.
function Large({ name, label }: { name: string; label: string }) {
  const source = useContext(Pictures)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current
    if (element === null || source === null) {
      return undefined
    }
    let wanted = true
    void source(name).then((blob) =>
      draw(element, blob, LONGEST_LARGE, () => wanted)
    )
    return () => {
      wanted = false
    }
  }, [name, source])
  return (
    <div className="max-h-[85vh] overflow-auto rounded-lg">
      <canvas
        ref={canvas}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- As above.
        role="img"
        aria-label={label}
        data-picture-large={name}
        className="block max-w-none bg-white"
      />
    </div>
  )
}
