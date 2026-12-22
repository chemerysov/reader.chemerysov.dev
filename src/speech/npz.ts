// Reads NumPy's .npz, a ZIP archive of arrays, as Kitten TTS ships its
// voices: each entry stored without compression, 32-bit floats.

/** The arrays of an archive, by name. */
export function readNpz(buffer: ArrayBuffer): Map<string, Float32Array> {
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  const text = new TextDecoder()
  const arrays = new Map<string, Float32Array>()
  let at = 0
  // Each entry opens with this signature; the directory after them does not.
  while (
    at + 30 <= buffer.byteLength &&
    view.getUint32(at, true) === 0x04034b50
  ) {
    const method = view.getUint16(at + 8, true)
    const size = view.getUint32(at + 18, true)
    const nameLength = view.getUint16(at + 26, true)
    const extraLength = view.getUint16(at + 28, true)
    const name = text.decode(bytes.subarray(at + 30, at + 30 + nameLength))
    const start = at + 30 + nameLength + extraLength
    if (method !== 0 || size === 0xffffffff) {
      throw new Error(`${name} is compressed, which Reader does not read.`)
    }
    // The array follows a header that says its type and shape, and ends in
    // a line break.
    const major = bytes[start + 6]
    const headerLength =
      major === 1
        ? view.getUint16(start + 8, true)
        : view.getUint32(start + 8, true)
    const data = start + (major === 1 ? 10 : 12) + headerLength
    const header = text.decode(bytes.subarray(start, data))
    if (!header.includes("'<f4'")) {
      throw new Error(`${name} does not hold 32-bit floats.`)
    }
    arrays.set(
      name.replace(/\.npy$/, ""),
      // A copy, aligned for floats wherever the entry starts.
      new Float32Array(buffer.slice(data, start + size))
    )
    at = start + size
  }
  return arrays
}
