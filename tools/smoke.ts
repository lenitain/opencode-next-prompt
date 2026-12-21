import { existsSync, readFileSync } from "node:fs"

/**
 * Loads both published entrypoints the way their hosts do: the TUI loader
 * imports `packages/tui/dist/index.js` (and `tui.js` re-exports it), while the
 * Desktop/Web app reads `packages/gui/gui/plugin.toml` and its CommonJS entry.
 * Catches a broken bundle, a missing manifest, cross-package files, or a
 * version drift before publishing.
 */
const tuiPkg = JSON.parse(readFileSync(new URL("../packages/tui/package.json", import.meta.url), "utf8")) as {
  name: string
  version: string
  exports: Record<string, unknown>
  files: string[]
}
if (tuiPkg.name !== "opencode-next-prompt-tui") {
  throw new Error(`unexpected TUI package name: ${tuiPkg.name}`)
}
if (!tuiPkg.exports["./tui"] || "./gui-experimental" in tuiPkg.exports) {
  throw new Error("TUI package must export only ./tui")
}
if (!tuiPkg.files.includes("dist") || !tuiPkg.files.includes("tui.js") || tuiPkg.files.includes("gui")) {
  throw new Error("TUI package files must include dist and tui.js without gui")
}

if (!existsSync(new URL("../packages/tui/dist/index.d.ts", import.meta.url))) {
  throw new Error("packages/tui/dist/index.d.ts is missing; run bun run compile")
}

const loaded = (await import("../packages/tui/dist/index.js")) as { default?: { id?: unknown; setup?: unknown } }
export {}

if (typeof loaded.default?.setup !== "function") {
  throw new Error("packages/tui/dist/index.js does not export a plugin definition with setup()")
}
if (loaded.default.id !== "opencode-next-prompt") {
  throw new Error(`packages/tui/dist/index.js exported an unexpected plugin id: ${String(loaded.default.id)}`)
}

const entryPath = "../packages/tui/tui.js"
const entry = (await import(entryPath)) as typeof loaded
if (typeof entry.default?.setup !== "function") {
  throw new Error("packages/tui/tui.js does not re-export the built plugin")
}

const guiPkg = JSON.parse(readFileSync(new URL("../packages/gui/package.json", import.meta.url), "utf8")) as {
  name: string
  version: string
  exports: Record<string, unknown>
  files: string[]
}
if (guiPkg.name !== "opencode-next-prompt-gui") {
  throw new Error(`unexpected GUI package name: ${guiPkg.name}`)
}
if (guiPkg.exports["./gui-experimental"] !== "./gui/plugin.toml" || "./tui" in guiPkg.exports) {
  throw new Error("GUI package must export only ./gui-experimental pointing at ./gui/plugin.toml")
}
if (!guiPkg.files.includes("gui") || guiPkg.files.includes("dist") || guiPkg.files.includes("tui.js")) {
  throw new Error("GUI package files must include gui without dist or tui.js")
}

const manifest = readFileSync(new URL("../packages/gui/gui/plugin.toml", import.meta.url), "utf8")
if (!manifest.includes(`version = "${guiPkg.version}"`)) {
  throw new Error("gui/plugin.toml version does not match packages/gui/package.json; run bun run compile")
}
if (!manifest.includes('entry = "index.js"')) {
  throw new Error("gui/plugin.toml must point at index.js")
}
if (!manifest.includes('id = "opencode-next-prompt"')) {
  throw new Error("gui/plugin.toml has an unexpected id")
}
if (!manifest.includes('contract = "1.22"')) {
  throw new Error("gui/plugin.toml must target contract 1.22")
}
if (!manifest.includes('os = ["linux", "macos", "windows", "web"]')) {
  throw new Error("gui/plugin.toml must target linux, macos, windows, and web")
}
if (!manifest.includes('capabilities = ["server-write"]')) {
  throw new Error("gui/plugin.toml must request server-write")
}
if (manifest.includes("__VERSION__")) {
  throw new Error("gui/plugin.toml still contains the version placeholder")
}

for (const file of ["../packages/gui/gui/index.js", "../packages/gui/gui/locales/en.json"]) {
  if (!existsSync(new URL(file, import.meta.url))) {
    throw new Error(`missing GUI build artifact: ${file}`)
  }
}

const guiEntry = readFileSync(new URL("../packages/gui/gui/index.js", import.meta.url), "utf8")
if (!guiEntry.includes("module.exports = plugin.defineWindow")) {
  throw new Error("packages/gui/gui/index.js does not export plugin.defineWindow")
}

// Evaluate the built GUI half the way the app does: a CommonJS module with the
// host's `@opencode/plugin` and relative requires inside the plugin folder.
function fakeSignal() {
  return {
    Connect: () => ({ Connected: true, Disconnect() {} }),
    Once: () => ({ Connected: true, Disconnect() {} }),
    Wait: () => new Promise(() => {}),
    Fire() {},
    Version: () => 0,
  }
}

const modules = new Map<string, { exports: unknown }>()
const guiRoot = new URL("../packages/gui/gui/", import.meta.url)

function loadGui(file: URL): unknown {
  const key = file.href
  const cached = modules.get(key)
  if (cached) return cached.exports
  const module = { exports: {} as unknown }
  modules.set(key, module)
  const require = (name: string) => {
    if (name === "@opencode/plugin") return { defineWindow: (setup: unknown) => ({ __half: "window", __setup: setup }) }
    if (!name.startsWith(".")) throw new Error(`unexpected GUI module: ${name}`)
    return loadGui(new URL(name, file))
  }
  new Function("require", "module", "exports", readFileSync(file, "utf8"))(require, module, module.exports)
  return module.exports
}

const half = loadGui(new URL("index.js", guiRoot)) as { __half?: string; __setup?: (ctx: unknown) => void }
if (half.__half !== "window" || typeof half.__setup !== "function") {
  throw new Error("packages/gui/gui/index.js did not define a window half")
}

const commands: Array<{ id: string; bind?: string; enabled?: unknown }> = []
const services = {
  Sessions: {
    Routed: () => null,
    Get: () => null,
    List: () => [],
    Open: () => [],
    Changed: fakeSignal(),
    RoutedChanged: fakeSignal(),
  },
  Server: {
    RequestAsync: async () => ({ ok: false, status: 0, text: "" }),
    EncodeUri: encodeURIComponent,
    OnEvent: () => fakeSignal(),
  },
  Composer: {
    Active: () => false,
    Text: () => "",
    Focused: () => false,
    SetGhostText() {},
    ClearGhostText() {},
    TextChanged: fakeSignal(),
    FocusChanged: fakeSignal(),
  },
  Models: { List: () => [] },
  Toast: {
    Show: () => ({ Dismiss() {} }),
    Info: () => ({ Dismiss() {} }),
    Error: () => ({ Dismiss() {} }),
    Success: () => ({ Dismiss() {} }),
  },
  Commands: { Keybind: () => null, Run: () => true },
  I18n: { T: (key: string) => key },
}

half.__setup({
  id: "opencode-next-prompt",
  options: {},
  CreateSignal: fakeSignal,
  GetService: (name: keyof typeof services) => services[name],
  AddCommand: (spec: (typeof commands)[number]) => {
    commands.push(spec)
    return { Withdraw() {}, Refresh() {} }
  },
  Disposing: fakeSignal(),
})

if (commands.length !== 1 || commands[0]?.id !== "accept") {
  throw new Error("the GUI half did not register its accept command")
}
if (commands[0]?.bind !== "right" || typeof commands[0]?.enabled !== "function") {
  throw new Error("the desktop accept command is missing its keybind or reactive enabled check")
}

console.log("package smoke ok")
