// eSpeak NG reads some of the dots that open the items of a list by their
// names, "black circle", where it passes over the plain one.
const NAMED = /^(\s*)[●▪■▫▶✔](?=\s|$)/

/** The text with the dot it opens with, if any, one that is not said. */
export const withoutDot = (text: string): string => text.replace(NAMED, "$1•")
