// The title a PDF gives itself, where it says something. Programs write one
// in for want of a title: the name of the file they printed, its address,
// "Untitled".

// The endings of the files documents are made from.
const FILE =
  /\.(?:html?|xhtml|php|aspx?|docx?|docm|dotx?|rtf|odt|pages|txt|md|tex|dvi|ps|eps|indd|qxd|pdf|pptx?|key|odp|xlsx?|csv|ai|psd|svg|png|jpe?g|tiff?)$/i
// A name given to what was never named.
const UNNAMED =
  /^(?:untitled(?:[\s_-]*\d+)?(?:\sdocument)?|(?:document|presentation|slide|book|sheet)\s?\d+|(?:microsoft|ms)\s(?:word|powerpoint|excel)\b.*|about:blank)$/i
// Where a page was printed from.
const ADDRESS =
  /^(?:[a-z][a-z0-9+.-]*:\/\/|(?:localhost|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:\/|$)|\/|[a-z]:\\)/i

/** The title a file gives itself, or null where it gives none worth showing. */
export function givenTitle(given: unknown): string | null {
  const title = typeof given === "string" ? given.trim() : ""
  return title.length <= 2 ||
    FILE.test(title) ||
    UNNAMED.test(title) ||
    ADDRESS.test(title)
    ? null
    : title
}

/** The name of a file without its ending, for a document to be named by. */
export function nameOfFile(name: string): string {
  return name.replace(/\.[a-z0-9]{1,5}$/i, "").trim() || "Untitled"
}
