import { readFileSync, writeFileSync } from "node:fs"
import { mkdir, rm } from "node:fs/promises"
import { escapeCjk } from "./escape.ts"

/**
 * Builds the terminal package: bundles the TUI entry with the shared core into
 * `packages/tui/dist/index.js` and writes its entry declaration.
 */
const ENTRY = "packages/tui/src/index.ts"
const OUT = "packages/tui/dist"

await rm(OUT, { recursive: true, force: true })
await mkdir(OUT, { recursive: true })

const result = await Bun.build({
  entrypoints: [ENTRY],
  outdir: OUT,
  target: "node",
  format: "esm",
  external: [
    "@opencode/plugin/tui",
    "@opencode/plugin/tui/context",
    "@opencode/client",
    "@opentui/core",
    "@opentui/solid",
    "solid-js",
  ],
  sourcemap: "none",
})

if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

const bundle = `${OUT}/index.js`
writeFileSync(bundle, escapeCjk(readFileSync(bundle, "utf8")))
writeFileSync(
  `${OUT}/index.d.ts`,
  [
    'import { Plugin } from "@opencode/plugin/tui"',
    "",
    "declare const opencodeNextPrompt: Plugin.Definition",
    "export default opencodeNextPrompt",
    "",
  ].join("\n"),
)

console.log("built packages/tui/dist/index.js and index.d.ts")
