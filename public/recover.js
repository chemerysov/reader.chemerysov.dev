// Asks again for a stylesheet or script of the site's own that failed to
// arrive, as on a weak connection: without it the page would stay bare.
function askAgain(el) {
  const url = new URL(el.href || el.src || "", location.href)
  const tries = Number(el.dataset.tries ?? 0) + 1
  if (url.origin !== location.origin || tries > 3) return
  const copy = document.createElement(el.localName)
  for (const { name, value } of el.attributes) copy.setAttribute(name, value)
  copy.dataset.tries = String(tries)
  // A new address, or the browser may repeat the failure it remembers.
  url.searchParams.set("try", String(tries))
  copy.setAttribute(el.localName === "link" ? "href" : "src", url.href)
  // In the same place, so the styles keep their order.
  setTimeout(() => el.replaceWith(copy), tries * 700)
}

addEventListener(
  "error",
  ({ target }) => {
    const sheet =
      target instanceof HTMLLinkElement && target.rel === "stylesheet"
    if (sheet || target instanceof HTMLScriptElement) askAgain(target)
  },
  true
)
// Those that failed before this ran.
for (const el of document.querySelectorAll('link[rel="stylesheet"]')) {
  if (!el.sheet) askAgain(el)
}
