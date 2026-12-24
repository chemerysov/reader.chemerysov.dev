// Bytes made into text, whatever encoding a file was written in.

/** What the importers need from where they run. */
export type Host = {
  /**
   * Text from bytes in an encoding the Encoding Standard names. Null for an
   * encoding it does not know, or when `fatal` and the bytes are not in it.
   */
  decode: (bytes: Uint8Array, encoding: string, fatal: boolean) => string | null
}

/** The bytes as Latin-1, for reading a file's marks before its encoding. */
export function ascii(bytes: Uint8Array, from = 0, to = bytes.length): string {
  let text = ""
  const end = Math.min(to, bytes.length)
  for (let at = from; at < end; at += 8192) {
    text += String.fromCharCode(...bytes.subarray(at, Math.min(end, at + 8192)))
  }
  return text
}

// The encoding a document names for itself near its start.
function declared(bytes: Uint8Array): string | null {
  const start = ascii(bytes, 0, 4096)
  return (
    /<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)["']/i.exec(start)?.[1] ??
    /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(start)?.[1] ??
    null
  )
}

// An encoding of one byte a letter, told by which bytes are common: Cyrillic
// text is mostly bytes above 127, and its small letters are far more common
// than its capitals, which sit elsewhere in KOI8-R than in Windows-1251.
function guessed(bytes: Uint8Array): string {
  let high = 0
  let letters = 0
  let upper = 0
  let lower = 0
  const end = Math.min(bytes.length, 200_000)
  for (let at = 0; at < end; at++) {
    const byte = bytes[at]!
    if (byte >= 0xc0) {
      high++
      if (byte >= 0xe0) {
        lower++
      } else {
        upper++
      }
    } else if ((byte | 0x20) >= 0x61 && (byte | 0x20) <= 0x7a) {
      letters++
    }
  }
  if (high <= (high + letters) * 0.4) {
    return "windows-1252"
  }
  return lower >= upper ? "windows-1251" : "koi8-u"
}

// Without the mark of its byte order, and with one kind of line end.
const clean = (text: string) =>
  text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")

/** A file's text. `named` is the encoding something else says it is in. */
export function decode(
  bytes: Uint8Array,
  host: Host,
  named?: string | null
): string {
  const [a, b, c] = bytes
  if (a === 0xef && b === 0xbb && c === 0xbf) {
    return clean(host.decode(bytes, "utf-8", false) ?? "")
  }
  if ((a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) {
    return clean(
      host.decode(bytes, a === 0xff ? "utf-16le" : "utf-16be", false) ?? ""
    )
  }
  const label = named ?? declared(bytes)
  // A document that calls itself UTF-16 and can be read as ASCII is not.
  if (label !== null && !/^utf-?16/i.test(label)) {
    const text = host.decode(bytes, label, false)
    if (text !== null) {
      return clean(text)
    }
  }
  // Before UTF-8, which UTF-16 of some scripts also passes for.
  const wide = sixteen(bytes)
  if (wide !== null) {
    return clean(host.decode(bytes, wide, false) ?? "")
  }
  const utf8 = host.decode(bytes, "utf-8", true)
  if (utf8 !== null) {
    return clean(utf8)
  }
  return clean(
    host.decode(bytes, guessed(bytes), false) ??
      host.decode(bytes, "utf-8", false) ??
      ""
  )
}

// UTF-16 with no mark of its byte order: the first byte of every pair, or
// the second, is one of very few values, since a text keeps to one script.
function sixteen(bytes: Uint8Array): "utf-16le" | "utf-16be" | null {
  const sample = bytes.subarray(0, 4000)
  if (bytes.length % 2 !== 0 || sample.length < 8) {
    return null
  }
  const even = new Map<number, number>()
  const odd = new Map<number, number>()
  for (let at = 0; at < sample.length; at++) {
    const counts = at % 2 === 0 ? even : odd
    counts.set(sample[at]!, (counts.get(sample[at]!) ?? 0) + 1)
  }
  // The share of a side's bytes that its three commonest values make up.
  const narrow = (counts: Map<number, number>) => {
    const most = [0, 0, 0]
    for (const count of counts.values()) {
      const least = most.indexOf(Math.min(...most))
      if (count > most[least]!) {
        most[least] = count
      }
    }
    return (most[0]! + most[1]! + most[2]!) / (sample.length / 2)
  }
  if (narrow(odd) > 0.95 && narrow(even) < 0.7) {
    return "utf-16le"
  }
  if (narrow(even) > 0.95 && narrow(odd) < 0.7) {
    return "utf-16be"
  }
  return null
}

/** Whether bytes are text at all: a file of something else has control bytes. */
export function isText(bytes: Uint8Array): boolean {
  const [a, b] = bytes
  if ((a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) {
    return true
  }
  const sample = bytes.subarray(0, 8000)
  let control = 0
  for (const byte of sample) {
    if (byte < 9 || (byte > 13 && byte < 32 && byte !== 27)) {
      control++
    }
  }
  return control <= sample.length * 0.01 || sixteen(bytes) !== null
}
