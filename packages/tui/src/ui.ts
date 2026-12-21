import type { Context, SlotMap } from "@opencode/plugin/tui/context"
import type { SuggestionStore } from "@opencode-next-prompt/core/state"
import { asPromptTextarea, type TextareaLike } from "./editor.ts"
import { debug } from "@opencode-next-prompt/core/debug"

const ARROW_KEYS: Record<string, string> = {
  right: "→",
  left: "←",
  up: "↑",
  down: "↓",
}

type PromptFooterInput = SlotMap["prompt.footer"]

/**
 * Shell mode is a field inside the prompt component (`!` flips it), not a
 * keymap mode: the keymap stays in `base`. The prompt footer slot publishes
 * that field, so read the live input whenever a decision is made instead of
 * caching a mode value at render time.
 */
export function createPromptMode(context: Context, sessionID: () => string | undefined) {
  let footer: PromptFooterInput | undefined

  const dispose = context.ui.slot({
    append: "prompt.footer",
    render: (input) => {
      footer = input
      return null
    },
  })

  return {
    isShell(): boolean {
      return footer !== undefined && footer.sessionID === sessionID() && footer.mode === "shell"
    },
    dispose,
  }
}

export type PromptModeController = ReturnType<typeof createPromptMode>

function displayKey(key: string): string {
  return ARROW_KEYS[key] ?? key
}

export type PlaceholderOptions = {
  context: Context
  store: SuggestionStore
  sessionID: () => string | undefined
  acceptKey: string
  /** Prefix the suggestion with ` [<key>] `; false shows the text alone. */
  showAcceptKey: boolean
  promptMode: PromptModeController
  /** Why the next action is already decided, or undefined when it is not. */
  blocker: (sessionID: string) => string | undefined
}

/**
 * Renders the suggestion into the prompt textarea's placeholder. There is no
 * slot inside the input in V2, so the controller writes the placeholder
 * directly: it re-applies on store changes, on the renderer's `focused_editor`
 * event, and — because the TUI rewrites the placeholder from its own reactive
 * memo (session switch, resize, shell change) — on every frame while a
 * suggestion is live. `sessionID()` answers which session the prompt edits.
 *
 * A focused multipart textarea is not proof of the prompt: permission
 * rejection and form answers are textareas in `base` mode too. `blocker`
 * mirrors the host's pending dialogs so those editors are never written to.
 *
 * The previous placeholder is saved before the first overwrite and restored
 * when the suggestion is discarded, so OpenCode's own hint is not lost.
 *
 * Deliberately free of solid-js: a plugin loaded at runtime resolves solid's
 * server build under bun's node conditions (createEffect would be a no-op)
 * and the plugin's copy of solid is not the TUI's copy anyway, so side effects
 * here must not depend on it.
 */
export function createPlaceholderController(options: PlaceholderOptions) {
  const { context, store, sessionID, acceptKey, showAcceptKey, promptMode, blocker } = options
  const marker = showAcceptKey ? ` [${displayKey(acceptKey)}] ` : ""
  let savedPlaceholder: string | null | undefined
  // The exact placeholder this controller last wrote. Ownership is decided by
  // equality rather than by the marker, so it also holds without a marker.
  let written: string | undefined

  const isOurs = (value: unknown): boolean => written !== undefined && value === written

  const restore = (editor: TextareaLike | null): void => {
    if (!editor || !isOurs(editor.placeholder)) return
    editor.placeholder = savedPlaceholder ?? null
    savedPlaceholder = undefined
    written = undefined
  }

  const apply = (): void => {
    const editor = asPromptTextarea(context.renderer.currentFocusedEditor)
    const current = store.read()
    const session = sessionID()
    debug("apply", {
      kind: current.kind,
      want: current.kind === "ready" ? current.sessionID : undefined,
      have: session,
      editor: editor !== null,
    })
    if (!editor) return
    if (current.kind !== "ready" || current.sessionID !== session) {
      restore(editor)
      return
    }
    if (promptMode.isShell()) {
      restore(editor)
      return
    }
    if (context.keymap.mode.current() !== "base") {
      restore(editor)
      return
    }
    if (blocker(current.sessionID)) {
      restore(editor)
      return
    }

    if (!isOurs(editor.placeholder)) {
      savedPlaceholder = typeof editor.placeholder === "string" ? editor.placeholder : null
    }
    const desired = marker + current.text
    // Write only on real changes: the setter is idempotent, which is what
    // lets the frame reconciler below settle after restoring our marker.
    if (editor.placeholder !== desired) editor.placeholder = desired
    written = desired
  }

  // TUI overwrites trigger a render, so reconciling on the next frame
  // restores our marker within one paint; when idle there is nothing to
  // defend, and frames skip the work entirely.
  const onFrame = (): void => {
    if (store.read().kind === "ready") apply()
  }

  let unsubscribe: (() => void) | null = null

  return {
    apply,
    start(): void {
      unsubscribe = store.subscribe(apply)
      context.renderer.on("focused_editor", apply)
      context.renderer.on("frame", onFrame)
    },
    dispose(): void {
      unsubscribe?.()
      unsubscribe = null
      context.renderer.off("focused_editor", apply)
      context.renderer.off("frame", onFrame)
      const editor = asPromptTextarea(context.renderer.currentFocusedEditor)
      if (editor && isOurs(editor.placeholder)) editor.placeholder = savedPlaceholder ?? null
      savedPlaceholder = undefined
      written = undefined
    },
  }
}

export type PlaceholderController = ReturnType<typeof createPlaceholderController>
