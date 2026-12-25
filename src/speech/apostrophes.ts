// Texts write the apostrophe in many ways, and a voice given one it does not
// know spells the whole word out, letter by letter.

// The modifier letter, the full-width one, the reversed one, and what
// Windows-1252 has in its place: an apostrophe wherever it stands.
const ANYWHERE = /[\u02BC\uFF07\u201B\u0092]/g

// Quotes, accents, primes and letters that look like one are one between two
// letters, also with an unseen space beside them.
const UNSEEN = "[\\u200B\\u2060\\uFEFF]*"
const BETWEEN = new RegExp(
  `(\\p{L})${UNSEEN}['\u2018\u2019\u00B4\`\u2032\u02B9\u02BB\u02BD\u02C8\uA78C\u055A]${UNSEEN}(?=\\p{L})`,
  "gu"
)

/** The text with every apostrophe in its words written as "'". */
export const straightened = (text: string): string =>
  text.replace(ANYWHERE, "'").replace(BETWEEN, "$1'")
