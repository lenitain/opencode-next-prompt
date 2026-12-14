import { spawnSync } from "node:child_process"
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

/**
 * Builds the desktop half into the folder the app reads as
 * `./gui-experimental`: `plugin.toml`, `locales/`, and CommonJS JavaScript.
 * The sources stay TypeScript under `src/`; the app evaluates the emitted
 * `.js` files directly.
 */
const root = process.cwd()
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string }
const out = join(root, "gui")

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const manifest = readFileSync(join(root, "src", "gui", "plugin.toml"), "utf8").replace(
  /^version = ".*"$/m,
  `version = "${pkg.version}"`,
)
writeFileSync(join(out, "plugin.toml"), manifest)
cpSync(join(root, "src", "gui", "locales"), join(out, "locales"), { recursive: true })

const tsc = join(root, "node_modules", "typescript", "bin", "tsc")
const result = spawnSync(process.execPath, [tsc, "-p", "tsconfig.gui.json"], { cwd: root, stdio: "inherit" })
if (result.status !== 0) {
  throw new Error(`tsc exited with ${result.status ?? "no status"}`)
}

console.log("built gui/plugin.toml and gui/**/*.js")
