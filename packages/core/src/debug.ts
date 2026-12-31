/**
 * Debug logging shared by the terminal and desktop plugins.
 *
 * The module owns no host environment lookup so it runs unchanged in Bun and
 * the desktop's Psychoscript VM. Each host opts in explicitly: the TUI's
 * `debug-node.ts` installs its file sink and enables logging from
 * `NEXT_PROMPT_DEBUG=1`; the desktop bundle keeps logging off and its fallback
 * sink is the window's console.
 */
export type DebugSink = (line: string) => void

let sink: DebugSink | undefined
let enabled = false

/** Replaces the destination for debug lines; undefined restores the console. */
export function setDebugSink(next: DebugSink | undefined): void {
  sink = next
}

/** Enables or disables debug logging for this host. */
export function setDebugEnabled(next: boolean): void {
  enabled = next
}

/** Whether debug logging is enabled. */
export function debugEnabled(): boolean {
  return enabled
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
