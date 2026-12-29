// What of a page of HTML is never read, and what stands around its article.
// The importers go by these on a saved page, the browser extension on the
// page in the browser (`extension/src/page-text.ts`).

// Never part of what is read.
export const SKIPPED = new Set([
  "audio",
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
// What is no part of the page, but laid over it or sold on it.
export const FOREIGN_NAMES = new Set([
  "ad",
  "ads",
  "advert",
  "advertisement",
  "centralnotice",
  "consent",
  "cookie",
  "cookies",
  "paywall",
  "sitenotice",
  "sponsored",
])
// Words in the names sites give to what surrounds an article.
export const CHROME_NAMES = new Set([
  ...FOREIGN_NAMES,
  "breadcrumb",
  "breadcrumbs",
  "comments",
  "disqus",
  "metadata",
  "modal",
  "navbox",
  "newsletter",
  "noprint",
  "pagination",
  "popup",
  "promo",
  "related",
  "share",
  "sharing",
  "sidebar",
  "social",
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

// A picture's description that describes nothing.
export const EMPTY_ALT =
  /^(?:cover|image|img|logo|photo|picture|figure|icon|illustration|graphic)?\s*\d*$|\.(?:jpe?g|png|gif|svg|webp)$/i

// The mark of a note: a number, a letter or a sign, perhaps in brackets.
export const NOTE_MARK = /^[[(]?(?:\d{1,4}|[a-z]|[*†‡§¶#]{1,3})[\])]?$/i
// What holds lists of links and little else: a menu, whatever it is called.
export const LINKED = new Set(["div", "ol", "section", "table", "ul"])
