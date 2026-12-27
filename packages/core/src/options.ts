export type Options = {
  acceptKey: string
  /** Prefix the suggestion with the accept key, as in `[→] text`. */
  showAcceptKey: boolean
  timeoutMs: number
}

export const DEFAULT_OPTIONS: Options = {
  acceptKey: "right",
  showAcceptKey: true,
  timeoutMs: 20_000,
}

const MIN_TIMEOUT_MS = 1_000
const MAX_TIMEOUT_MS = 300_000
const INVALID_KEYS = new Set(["", "none", "false"])

/**
 * Plugin options come from JSON and are untyped at runtime. Reject values that
 * would break the keymap or the prediction deadline, and report each fallback
 * instead of failing inside the TUI.
 */
export function normalizeOptions(raw: unknown): { options: Options; warnings: string[] } {
  const source = raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const warnings: string[] = []

  let acceptKey = DEFAULT_OPTIONS.acceptKey
  if (source.acceptKey !== undefined) {
    const value = typeof source.acceptKey === "string" ? source.acceptKey.trim() : ""
    if (value && !INVALID_KEYS.has(value.toLowerCase())) acceptKey = value
    else warnings.push(`acceptKey must be a key name (got ${describe(source.acceptKey)}); using "${acceptKey}"`)
  }

  let showAcceptKey = DEFAULT_OPTIONS.showAcceptKey
  if (source.showAcceptKey !== undefined) {
    if (typeof source.showAcceptKey === "boolean") showAcceptKey = source.showAcceptKey
    else
      warnings.push(`showAcceptKey must be a boolean (got ${describe(source.showAcceptKey)}); using ${showAcceptKey}`)
  }

  let timeoutMs = DEFAULT_OPTIONS.timeoutMs
  if (source.timeoutMs !== undefined) {
    const value = source.timeoutMs
    if (typeof value === "number" && Number.isFinite(value) && value >= MIN_TIMEOUT_MS && value <= MAX_TIMEOUT_MS) {
      timeoutMs = Math.round(value)
    } else {
      warnings.push(
        `timeoutMs must be a number between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS} (got ${describe(value)}); using ${timeoutMs}`,
      )
    }
  }

  return {
    options: {
      acceptKey,
      showAcceptKey,
      timeoutMs,
    },
    warnings,
  }
}

function describe(value: unknown): string {
  if (value === undefined) return "undefined"
  if (value === null) return "null"
  if (typeof value === "string") return JSON.stringify(value)
  return String(value)
}
