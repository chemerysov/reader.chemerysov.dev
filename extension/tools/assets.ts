// Puts into the extension's build what its scripts do not bundle: the
// manifest, the icons, eSpeak NG's data and the script that sets the theme.
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Plugin } from "vite"

import { isolation, policy } from "../../tools/headers.ts"

async function read(file: string): Promise<Record<string, unknown>> {
  const value: unknown = JSON.parse(await readFile(file, "utf8"))
  if (typeof value !== "object" || value === null) {
    throw new Error(`${file} holds no object.`)
  }
  return { ...value }
}

export function assets({ root, out }: { root: string; out: string }): Plugin {
  return {
    name: "reader:extension-assets",
    apply: "build",
    async closeBundle() {
      const extension = join(root, "extension")
      const { version } = await read(join(root, "package.json"))
      const manifest = {
        ...(await read(join(extension, "manifest.json"))),
        version,
        // The pages of the extension get what the site's pages are served
        // with (`tools/headers.ts`), but for who may frame them, which an
        // extension's pages leave to the browser.
        content_security_policy: {
          extension_pages: policy["Content-Security-Policy"].replace(
            /; frame-ancestors [^;]+/,
            ""
          ),
        },
        cross_origin_opener_policy: {
          value: isolation["Cross-Origin-Opener-Policy"],
        },
        cross_origin_embedder_policy: {
          value: isolation["Cross-Origin-Embedder-Policy"],
        },
      }
      await mkdir(out, { recursive: true })
      await writeFile(
        join(out, "manifest.json"),
        `${JSON.stringify(manifest, null, 2)}\n`
      )
      await cp(join(extension, "icons"), join(out, "icons"), {
        recursive: true,
      })
      await cp(
        join(root, "public", "espeak-ng-data"),
        join(out, "espeak-ng-data"),
        { recursive: true }
      )
      await cp(join(root, "public", "theme.js"), join(out, "theme.js"))
    },
  }
}
