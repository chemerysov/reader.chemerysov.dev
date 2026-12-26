// What of a page of HTML is never read, and what stands around its article.
// The importers go by these on a saved page, the browser extension on the
// page in the browser (`extension/src/page-text.ts`).

// Never part of what is read.
export const SKIPPED = new Set([
  "audio",
  "button",
  "canvas",
  "datalist",
  "dialog",
  "embed",
  "head",
  "iframe",
  "input",
  "map",
  "noscript",
  "object",
  "rp",
  "rt",
  "script",
  "select",
  "style",
  "template",
  "textarea",
  "title",
  "video",
])

// Around a web page's article: its site's menus and the like.
export const CHROME = new Set(["aside", "footer", "nav"])
export const CHROME_ROLES = new Set([
  "alert",
  "banner",
  "complementary",
  "contentinfo",
  "dialog",
  "navigation",
  "search",
])
// Words in the names sites give to what surrounds an article.
export const CHROME_NAMES = new Set([
  "ad",
  "ads",
  "advert",
  "advertisement",
  "breadcrumb",
  "breadcrumbs",
  "comments",
  "consent",
  "cookie",
  "cookies",
  "disqus",
  "metadata",
  "modal",
  "navbox",
  "newsletter",
  "noprint",
  "pagination",
  "paywall",
  "popup",
  "promo",
  "related",
  "share",
  "sharing",
  "sidebar",
  "social",
  "sponsored",
  "subscribe",
  "toc",
])
// Meant for screen readers or for nobody.
export const UNSEEN_NAMES = new Set([
  "hidden",
  "mw-editsection",
  "screen-reader-text",
  "sr-only",
  "visually-hidden",
  "visuallyhidden",
])

// The mark of a note: a number, a letter or a sign, perhaps in brackets.
export const NOTE_MARK = /^[[(]?(?:\d{1,4}|[a-z]|[*†‡§¶#]{1,3})[\])]?$/i
// What holds lists of links and little else: a menu, whatever it is called.
export const LINKED = new Set(["div", "ol", "section", "table", "ul"])
