// What PDF.js asks of a browser that those before 2024 lack: Chromium 109,
// the last for Windows 7 and 8, and Safari before 17.4. Its build for older
// browsers brings the rest itself. Loaded before PDF.js, on the page and in
// its worker.

function provide(target: object, name: string, value: unknown) {
  if (!(name in target)) {
    Object.defineProperty(target, name, {
      value,
      writable: true,
      configurable: true,
    })
  }
}

provide(Promise, "withResolvers", function withResolvers<
  T,
>(this: PromiseConstructor) {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new this<T>((done, failed) => {
    resolve = done
    reject = failed
  })
  return { promise, resolve, reject }
})

provide(Array.prototype, "toSpliced", function toSpliced<
  T,
>(this: T[], ...changes: [start: number, deleteCount: number, ...items: T[]]) {
  const copy = [...this]
  copy.splice(...changes)
  return copy
})

provide(Array.prototype, "with", function replaced<
  T,
>(this: T[], index: number, value: T) {
  const copy = [...this]
  const at = index < 0 ? copy.length + index : index
  if (at < 0 || at >= copy.length) {
    throw new RangeError("Invalid index")
  }
  copy[at] = value
  return copy
})

provide(AbortSignal, "any", (signals: Iterable<AbortSignal>) => {
  const controller = new AbortController()
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason)
      break
    }
    signal.addEventListener("abort", () => controller.abort(signal.reason), {
      once: true,
      signal: controller.signal,
    })
  }
  return controller.signal
})

/** A buffer's contents in a new buffer, the old one let go of. */
function moved(this: ArrayBuffer, length = this.byteLength): ArrayBuffer {
  if (length === this.byteLength) {
    return structuredClone(this, { transfer: [this] })
  }
  const next = new ArrayBuffer(length)
  new Uint8Array(next).set(
    new Uint8Array(this, 0, Math.min(length, this.byteLength))
  )
  structuredClone(this, { transfer: [this] })
  return next
}

provide(ArrayBuffer.prototype, "transfer", moved)
provide(ArrayBuffer.prototype, "transferToFixedLength", moved)
