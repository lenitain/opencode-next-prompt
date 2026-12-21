import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { escapeCjk } from "./escape.ts"

/**
 * Builds the Desktop/Web GUI package: copies the manifest and locales into
 * `packages/gui/gui/`, injects the package version, and bundles the window
 * entry with the shared core into `packages/gui/gui/index.js` as CommonJS.
 */
const pkg = JSON.parse(readFileSync("packages/gui/package.json", "utf8")) as { version: string }
const OUT = "packages/gui/gui"

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

const manifest = readFileSync("packages/gui/src/plugin.toml", "utf8").replace(
  /^version = ".*"$/m,
  `version = "${pkg.version}"`,
)
writeFileSync(join(OUT, "plugin.toml"), manifest)
cpSync("packages/gui/src/locales", join(OUT, "locales"), { recursive: true })

const result = await Bun.build({
  entrypoints: ["packages/gui/src/index.ts"],
  outdir: OUT,
  target: "node",
  format: "cjs",
  external: ["@opencode/plugin", "@opencode/client"],
  sourcemap: "none",
})

if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

const bundle = join(OUT, "index.js")
writeFileSync(bundle, escapeCjk(readFileSync(bundle, "utf8")))

console.log("built packages/gui/gui/plugin.toml, locales, and index.js")
