// A note of a document is a quotation that opens with its mark, as "[1]"
// (`src/import/notes.ts` writes them so).

const NOTE = /^\[(?:\d{1,4}|[a-z]|[*†‡§¶#]{1,3})\](?:\s|$)/i

/** Whether a quotation of these words is a note. */
export const isNote = (words: string) => NOTE.test(words)
