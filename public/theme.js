// Sets the theme the reader chose in Reader's settings before the page is
// drawn, and again when the choice or the system's own theme changes. Without
// it the page is light.
function applyTheme() {
  let theme = "system"
  try {
    theme = JSON.parse(localStorage.getItem("reader-settings") ?? "{}").theme
  } catch {
    // Storage is off, or holds something else: the system's theme.
  }
  const dark =
    theme === "dark" ||
    (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)
  document.documentElement.dataset.theme = dark ? "dark" : "light"
}

applyTheme()
matchMedia("(prefers-color-scheme: dark)").addEventListener(
  "change",
  applyTheme
)
// A change in another tab, and one in this tab, which the app announces.
addEventListener("storage", applyTheme)
addEventListener("reader-settings", applyTheme)

// The page is held back until its typeface is here, so that it opens in its
// final shape; the styles show it by themselves after a while.
document.documentElement.dataset.fonts = "awaited"
function showPage() {
  delete document.documentElement.dataset.fonts
}
// The first frame comes once the stylesheet has named the typeface.
requestAnimationFrame(() => {
  document.fonts.load('1em "Inter Variable"').then(showPage, showPage)
})
