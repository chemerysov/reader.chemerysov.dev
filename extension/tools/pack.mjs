// Packs the extension's build into extension/reader-<version>.zip for the
// Chrome Web Store. The build links its source at the commit it was made from,
// so that commit has to be complete and on GitHub.
//   pnpm pack:extension
import { execFileSync } from "node:child_process"
import { readFile, rm } from "node:fs/promises"
import { resolve } from "node:path"

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim()

if (git("status", "--porcelain") !== "") {
  throw new Error("Commit the changes first: the build names its commit.")
}
if (git("branch", "--remotes", "--contains", "HEAD") === "") {
  throw new Error("Push the commit first: the build links to it.")
}

const dist = resolve("extension/dist")
const { version } = JSON.parse(await readFile(`${dist}/manifest.json`, "utf8"))
const file = resolve(`extension/reader-${version}.zip`)
await rm(file, { force: true })
// The manifest has to stand at the top of the archive.
execFileSync("zip", ["-qrX", file, "./", "-x", "*.DS_Store"], { cwd: dist })
console.log(file)
