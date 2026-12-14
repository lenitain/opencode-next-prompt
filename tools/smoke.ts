import { existsSync, readFileSync } from "node:fs"

/**
 * Loads the built entrypoints the way the hosts do: the TUI loader imports
 * `dist/index.js` (and `tui.js` re-exports it), while the desktop app reads
 * `gui/plugin.toml` and its entry module. Catches a broken relative import,
 * a missing manifest, or a version drift before publishing.
 */
const loaded = (await import("../dist/index.js")) as { default?: { id?: unknown; setup?: unknown } }

export {}

if (typeof loaded.default?.setup !== "function") {
  throw new Error("dist/index.js does not export a plugin definition with setup()")
}
if (loaded.default.id !== "opencode-next-prompt") {
  throw new Error(`dist/index.js exported an unexpected plugin id: ${String(loaded.default.id)}`)
}

const entryPath = "../tui.js"
const entry = (await import(entryPath)) as typeof loaded
if (typeof entry.default?.setup !== "function") {
  throw new Error("tui.js does not re-export the built plugin")
}

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  version: string
  exports: Record<string, string>
}
if (pkg.exports["./gui-experimental"] !== "./gui/plugin.toml") {
  throw new Error(`package.json ./gui-experimental must point at ./gui/plugin.toml`)
}

const manifest = readFileSync(new URL("../gui/plugin.toml", import.meta.url), "utf8")
if (!manifest.includes(`version = "${pkg.version}"`)) {
  throw new Error("gui/plugin.toml version does not match package.json; run bun run compile")
}
if (!manifest.includes('entry = "gui/index.js"')) {
  throw new Error("gui/plugin.toml must point at gui/index.js")
}
if (!manifest.includes('id = "opencode-next-prompt"')) {
  throw new Error("gui/plugin.toml has an unexpected id")
}
if (manifest.includes("__VERSION__")) {
  throw new Error("gui/plugin.toml still contains the version placeholder")
}

for (const file of ["../gui/gui/index.js", "../gui/gui/controller.js", "../gui/options.js", "../gui/locales/en.json"]) {
  if (!existsSync(new URL(file, import.meta.url))) {
    throw new Error(`missing GUI build artifact: ${file}`)
  }
}

const guiEntry = readFileSync(new URL("../gui/gui/index.js", import.meta.url), "utf8")
if (!guiEntry.includes("module.exports = plugin.defineWindow")) {
  throw new Error("gui/gui/index.js does not export plugin.defineWindow")
}

// Evaluate the built desktop half the way the app does: a CommonJS module with
// the host's `@opencode/plugin` and relative requires inside the plugin folder.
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
const guiRoot = new URL("../gui/", import.meta.url)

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

const half = loadGui(new URL("gui/index.js", guiRoot)) as { __half?: string; __setup?: (ctx: unknown) => void }
if (half.__half !== "window" || typeof half.__setup !== "function") {
  throw new Error("gui/gui/index.js did not define a window half")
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
  throw new Error("the desktop half did not register its accept command")
}
if (commands[0]?.bind !== "right" || typeof commands[0]?.enabled !== "function") {
  throw new Error("the desktop accept command is missing its keybind or reactive enabled check")
}

console.log("dist smoke ok")
