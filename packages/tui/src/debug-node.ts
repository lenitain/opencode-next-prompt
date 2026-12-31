import { appendFileSync, renameSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setDebugEnabled, setDebugSink } from "@opencode-next-prompt/core/debug"

/** Where debug output lands while running inside the real TUI. */
export const DEBUG_LOG_FILE = join(tmpdir(), "opencode-next-prompt.log")
const MAX_DEBUG_LOG_BYTES = 1_000_000

let logFile: string | undefined

/** Overrides the log destination (used by tests). */
export function setDebugLogFile(file: string | undefined): void {
  logFile = file
}

function targetFile(): string {
  return logFile ?? process.env.NEXT_PROMPT_DEBUG_FILE ?? DEBUG_LOG_FILE
}

function rotateIfNeeded(file: string): void {
  try {
    if (statSync(file).size > MAX_DEBUG_LOG_BYTES) renameSync(file, `${file}.1`)
  } catch {
    // Missing file or a filesystem without rename support: append anyway.
  }
}

// Installed when the TUI imports this module. The desktop bundle never loads
// it, so `node:fs` stays out of the window; the shared core reads no host globals.
setDebugEnabled(Boolean(process.env.NEXT_PROMPT_DEBUG))
setDebugSink((line) => {
  const file = targetFile()
  try {
    rotateIfNeeded(file)
    appendFileSync(file, line)
  } catch {
    // Never let diagnostics break the plugin.
  }
})
