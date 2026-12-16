export type Options = {
    acceptKey: string;
    /** Prefix the suggestion with the accept key, as in `[→] text`. */
    showAcceptKey: boolean;
    timeoutMs: number;
    model?: string;
    variant?: string;
    includeToolContext: boolean;
    autoSubmit: boolean;
    autoSubmitDelayMs: number;
};
export declare const DEFAULT_OPTIONS: Options;
/**
 * Plugin options come from JSON and are untyped at runtime. Reject values that
 * would break the keymap, the prediction deadline, or the tool-context switch,
 * and report each fallback instead of failing inside the TUI.
 */
export declare function normalizeOptions(raw: unknown): {
    options: Options;
    warnings: string[];
};
