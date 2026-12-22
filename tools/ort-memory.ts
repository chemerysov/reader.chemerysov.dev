// onnxruntime-web reserves its shared WebAssembly memory with a 4 GiB maximum,
// which Safari on iOS refuses ("RangeError: Out of memory"), so the model never
// loads there. The build caps it at 2 GiB, which iOS accepts and the model
// stays well under. The development server serves onnxruntime-web unchanged.
import type { Plugin } from "vite"

const FILE = /\/onnxruntime-web\/dist\/ort\.(?:wasm|webgpu)\.bundle\.min\.mjs$/
const FROM = "maximum:65536,shared:!0"
const TO = "maximum:32768,shared:!0"

export function ortMemory(): Plugin {
  return {
    name: "reader:ort-memory",
    apply: "build",
    transform(code, id) {
      if (!FILE.test(id)) {
        return null
      }
      if (code.split(FROM).length !== 2) {
        throw new Error(
          `onnxruntime-web no longer reserves its memory as "${FROM}"; check whether Safari on iOS still needs tools/ort-memory.ts.`
        )
      }
      return { code: code.replace(FROM, TO), map: null }
    },
  }
}
