// The sentence under the pointer, the sentence being read and the word in
// it, in Reader's accent: thin behind dark letters, and solid behind light
// ones, dark enough for them to be read on (the page's letters keep their own
// colour, which the word's do not in `src/index.css`). What tells the two
// apart is the lightness of the letters.
const LIGHT = "clamp(0, (l - 0.55) * 20, 1)"
/** The styles of the highlights over another site's page. */
export const HIGHLIGHTS = `
::highlight(reader-hover) {
  background-color: color-mix(in oklab, currentColor 9%, transparent);
}
::highlight(reader-sentence) {
  background-color: oklch(0.55 0.16 277 / 12%);
  background-color: oklch(from currentColor calc(0.55 - 0.18 * ${LIGHT}) calc(0.16 - 0.07 * ${LIGHT}) 280 / calc(0.12 + 0.88 * ${LIGHT}));
}
::highlight(reader-word) {
  background-color: oklch(0.55 0.16 277 / 30%);
  background-color: oklch(from currentColor 0.54 calc(0.16 + 0.03 * ${LIGHT}) 280 / calc(0.28 + 0.72 * ${LIGHT}));
}`
