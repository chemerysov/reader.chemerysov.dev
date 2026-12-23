// The models that read the pages of a PDF, on Hugging Face at fixed
// revisions like the voices: PP-DocLayoutV4, which tells the parts of a page
// and the order they are read in, and PP-OCR, which finds the lines of text
// in the picture of a page and reads them.

import { CACHE, type ModelFile } from "@/speech/files"

const hub = (repository: string, revision: string, path: string) =>
  `https://huggingface.co/PaddlePaddle/${repository}/resolve/${revision}/${path}`

export const LAYOUT: ModelFile = {
  url: hub(
    "PP-DocLayoutV4_onnx",
    "beb3488e0d7f3a3610d5dc9c2277de8fbdf40d1c",
    "inference.onnx"
  ),
  megabytes: 136.8,
}

export const DETECTION: ModelFile = {
  url: hub(
    "PP-OCRv6_small_det_onnx",
    "28fe5895c24fd108c19eb3e8479f4ab385fbfc62",
    "inference.onnx"
  ),
  megabytes: 9.9,
}

/** The writing a recognition model reads. */
export type Script = "latin" | "cyrillic"

const recognition = (
  repository: string,
  revision: string,
  megabytes: number
): [model: ModelFile, letters: ModelFile] => [
  { url: hub(repository, revision, "inference.onnx"), megabytes },
  // The letters the model's answers stand for are listed in its settings.
  { url: hub(repository, revision, "inference.yml"), megabytes: 0.15 },
]

/**
 * PP-OCRv6 reads the Latin and Greek alphabets, Chinese and Japanese; the
 * East Slavic model of PP-OCRv5 reads Cyrillic, which the newer one lacks.
 */
export const RECOGNITION: Record<Script, [ModelFile, ModelFile]> = {
  latin: recognition(
    "PP-OCRv6_small_rec_onnx",
    "b8f84f0b80c529de40b4fbb3544b84fa7233a513",
    21.2
  ),
  cyrillic: recognition(
    "eslav_PP-OCRv5_mobile_rec_onnx",
    "9a32171fc5718746875e1a261818884517975013",
    7.9
  ),
}

const OWNED = ["/PP-DocLayoutV4_onnx/", "/PP-OCRv6_", "_PP-OCRv5_"]
const isOurs = (url: string) => OWNED.some((part) => url.includes(part))

/** How many megabytes of the page models this browser keeps. */
export async function keptPageModels(): Promise<number> {
  try {
    const cache = await caches.open(CACHE)
    const ours = (await cache.keys()).filter((request) => isOurs(request.url))
    const sizes = await Promise.all(
      ours.map(
        async (request) =>
          (await (await cache.match(request))?.blob())?.size ?? 0
      )
    )
    return sizes.reduce((sum, size) => sum + size, 0) / 1e6
  } catch {
    // A browser without a cache keeps none.
    return 0
  }
}

/** Removes the page models' files from this browser. */
export async function forgetPageModels() {
  const cache = await caches.open(CACHE)
  for (const request of await cache.keys()) {
    if (isOurs(request.url)) {
      // oxlint-disable-next-line no-await-in-loop -- A handful of files.
      await cache.delete(request)
    }
  }
}
