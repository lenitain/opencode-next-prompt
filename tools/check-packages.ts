import { spawnSync } from "node:child_process"
import { join } from "node:path"

/**
 * Packs both publishable packages dry-run style and checks that each tarball
 * carries only its own half.
 */
type PackResult = {
  name: string
  version: string
  files: Array<{ path: string }>
}

function pack(dir: string): PackResult {
  const result = spawnSync("npm", ["pack", "--dry-run", "--json"], {
    cwd: join(process.cwd(), dir),
    encoding: "utf8",
  })
  if (result.status !== 0) {
    throw new Error(`npm pack failed in ${dir}: ${result.stderr || result.stdout}`)
  }
  const parsed = JSON.parse(result.stdout) as PackResult[]
  const packResult = parsed[0]
  if (!packResult) throw new Error(`npm pack returned no result for ${dir}`)
  return packResult
}

function paths(result: PackResult): string[] {
  return result.files.map((file) => file.path)
}

const tui = pack("packages/tui")
const tuiFiles = paths(tui)
if (tui.name !== "opencode-next-prompt-tui") throw new Error(`unexpected tarball name: ${tui.name}`)
if (!tuiFiles.includes("dist/index.js") || !tuiFiles.includes("tui.js")) {
  throw new Error("TUI tarball is missing dist/index.js or tui.js")
}
if (tuiFiles.some((file) => file.startsWith("gui/") || file.endsWith("plugin.toml"))) {
  throw new Error("TUI tarball contains GUI files")
}

const gui = pack("packages/gui")
const guiFiles = paths(gui)
if (gui.name !== "opencode-next-prompt-gui") throw new Error(`unexpected tarball name: ${gui.name}`)
if (!guiFiles.includes("gui/plugin.toml") || !guiFiles.includes("gui/index.js")) {
  throw new Error("GUI tarball is missing gui/plugin.toml or gui/index.js")
}
if (guiFiles.some((file) => file.startsWith("dist/") || file === "tui.js")) {
  throw new Error("GUI tarball contains TUI files")
}

console.log(`pack check ok: ${tui.name}@${tui.version}, ${gui.name}@${gui.version}`)
