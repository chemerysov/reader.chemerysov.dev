// What the recording of the landing page reads: the text of every element
// marked `data-narrated`, in the page's order.

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#x27;": "'",
}

/** The texts read, from the page's HTML as React writes it. */
export function narrated(html: string): string[] {
  const marked =
    /<([a-z0-9]+)\b[^>]*\sdata-narrated(?:="")?[^>]*>([\s\S]*?)<\/\1>/g
  return [...html.matchAll(marked)].map((match) =>
    (match[2] ?? "")
      .replace(/<[^>]*>/g, "")
      .replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITIES[entity] ?? "")
  )
}
