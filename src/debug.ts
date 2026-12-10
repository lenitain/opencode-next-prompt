/**
 * Debug logging shared by the terminal and desktop plugins.
 *
 * The TUI installs a file sink in `debug-node.ts`; the desktop bundle has no
 * filesystem access, so it falls back to the window's console. Enable either
 * with `NEXT_PROMPT_DEBUG=1` (or the globalThis flag used by tests).
 */
export type DebugSink = (line: string) => void

let sink: DebugSink | undefined

/** Replaces the destination for debug lines; undefined restores the console. */
export function setDebugSink(next: DebugSink | undefined): void {
  sink = next
}

/** Whether debug logging is enabled by the environment or a test. */
export function debugEnabled(): boolean {
  const globalFlag = (globalThis as { NEXT_PROMPT_DEBUG?: boolean }).NEXT_PROMPT_DEBUG
  if (globalFlag) return true
  if (typeof process === "undefined") return false
  return Boolean(process.env?.NEXT_PROMPT_DEBUG)
}

function stringify(extra: unknown): string {
  if (extra === undefined) return ""
  if (typeof extra === "string") return extra
  try {
    return JSON.stringify(extra)
  } catch {
    return String(extra)
  }
}

export function debug(message: string, extra?: unknown): void {
  if (!debugEnabled()) return
  const detail = stringify(extra)
  const line = `${new Date().toISOString()} ${message}${detail ? ` ${detail}` : ""}\n`
  try {
    if (sink) {
      sink(line)
      return
    }
    // The TUI captures console output; the desktop keeps it in the window console.
    console.debug(`[opencode-next-prompt] ${line.trimEnd()}`)
  } catch {
    // Never let diagnostics break the plugin.
  }
}
