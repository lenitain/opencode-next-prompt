import type { Context } from "@opencode/plugin/tui/context";
import type { SuggestionStore } from "./state.js";
/**
 * Shell mode is a field inside the prompt component (`!` flips it), not a
 * keymap mode: the keymap stays in `base`. The prompt footer slot publishes
 * that field, so read the live input whenever a decision is made instead of
 * caching a mode value at render time.
 */
export declare function createPromptMode(context: Context, sessionID: () => string | undefined): {
    isShell(): boolean;
    dispose: () => void;
};
export type PromptModeController = ReturnType<typeof createPromptMode>;
export type PlaceholderOptions = {
    context: Context;
    store: SuggestionStore;
    sessionID: () => string | undefined;
    acceptKey: string;
    /** Prefix the suggestion with ` [<key>] `; false shows the text alone. */
    showAcceptKey: boolean;
    promptMode: PromptModeController;
    /** Why the next action is already decided, or undefined when it is not. */
    blocker: (sessionID: string) => string | undefined;
};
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
export declare function createPlaceholderController(options: PlaceholderOptions): {
    apply: () => void;
    start(): void;
    dispose(): void;
};
export type PlaceholderController = ReturnType<typeof createPlaceholderController>;
