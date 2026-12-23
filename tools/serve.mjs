// Serves the build on a port the system picks, with the headers it gets in
// production, so that checks never touch the app's own port, 8011.
// `node tools/serve.mjs` prints the address and runs until stopped; the test
// scripts start one of their own.
import { createHash } from "node:crypto"
import { createReadStream, createWriteStream, existsSync } from "node:fs"
import { mkdir, readFile, rename, stat } from "node:fs/promises"
import { createServer } from "node:http"
import { extname, join, normalize, resolve } from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { fileURLToPath } from "node:url"

import { muteWebAudio } from "../test/silence.mjs"
import { isolation, policy } from "./headers.ts"

// Checks are never heard: every page served here first loads a script that
// mutes its Web Audio, which also holds for the simulators, where the test
// scripts cannot reach. A file of its own, for the content policy.
const SILENCE = "/__silence.js"
const silence = `(${muteWebAudio.toString()})()\n`

// The models' files, kept on disk between runs: every run serves the build
// from another port, so a browser's own copy would never be found again.
// The scripts served here ask this server for them in place of Hugging Face,
// under this path followed by the file's own address.
export const MODELS = "/__models/"
const HUB = "https://huggingface.co/"
const KEPT = "node_modules/.cache/reader-models"
const fetching = new Map()

async function model(url) {
  const file = join(KEPT, createHash("sha256").update(url).digest("hex"))
  if (!existsSync(file)) {
    if (!fetching.has(url)) {
      fetching.set(
        url,
        (async () => {
          const response = await fetch(url)
          if (!response.ok) {
            throw new Error(`${url}: ${response.status}`)
          }
          await mkdir(KEPT, { recursive: true })
          await pipeline(
            Readable.fromWeb(response.body),
            createWriteStream(`${file}.part`)
          )
          await rename(`${file}.part`, file)
        })().finally(() => fetching.delete(url))
      )
    }
    await fetching.get(url)
  }
  return file
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".mp3": "audio/mpeg",
}

function headers(type) {
  return { "content-type": type, ...isolation, ...policy }
}

export function serve(dir = "dist", host = "127.0.0.1") {
  const root = resolve(dir)
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(
      new URL(req.url ?? "/", "http://x").pathname
    )
    if (path === SILENCE) {
      res.writeHead(200, headers(TYPES[".js"])).end(silence)
      return
    }
    if (path.startsWith(MODELS)) {
      const url = path.slice(MODELS.length)
      try {
        if (!url.startsWith(HUB)) {
          throw new Error("Not a model.")
        }
        const file = await model(url)
        res.writeHead(200, {
          ...headers("application/octet-stream"),
          "content-length": (await stat(file)).size,
          "access-control-allow-origin": "*",
        })
        createReadStream(file).pipe(res)
      } catch (error) {
        res.writeHead(502, { "content-type": "text/plain" }).end(String(error))
      }
      return
    }
    // The app's addresses are all its one page, as nginx.conf serves them.
    const inApp = path.startsWith("/app/") && extname(path) === ""
    let file = normalize(join(root, inApp ? "/app/" : path))
    if (!file.startsWith(root)) {
      res.writeHead(403).end()
      return
    }
    let status = 200
    try {
      if ((await stat(file)).isDirectory()) {
        file = join(file, "index.html")
      }
      await stat(file)
    } catch {
      file = join(root, "404.html")
      status = 404
    }
    try {
      let body = await readFile(file)
      if (extname(file) === ".js" && body.includes(HUB)) {
        body = Buffer.from(
          body
            .toString()
            .replaceAll(HUB, `http://${req.headers.host}${MODELS}${HUB}`)
        )
      }
      if (extname(file) === ".html") {
        body = Buffer.from(
          body
            .toString()
            .replace("<head>", `<head><script src="${SILENCE}"></script>`)
        )
      }
      res
        .writeHead(
          status,
          headers(TYPES[extname(file)] ?? "application/octet-stream")
        )
        .end(body)
    } catch {
      res.writeHead(404, { "content-type": "text/plain" }).end("Not found\n")
    }
  })
  return new Promise((done) =>
    server.listen(0, host, () =>
      done({
        url: `http://${host === "0.0.0.0" ? "localhost" : host}:${server.address().port}`,
        close: () => server.close(),
      })
    )
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log((await serve(process.argv[2])).url)
}
