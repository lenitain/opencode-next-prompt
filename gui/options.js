"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_OPTIONS = void 0;
exports.normalizeOptions = normalizeOptions;
exports.DEFAULT_OPTIONS = {
    acceptKey: "right",
    showAcceptKey: true,
    timeoutMs: 20_000,
    includeToolContext: false,
    autoSubmit: false,
    autoSubmitDelayMs: 30_000,
};
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 300_000;
const MIN_AUTO_SUBMIT_DELAY_MS = 1_000;
const MAX_AUTO_SUBMIT_DELAY_MS = 600_000;
const INVALID_KEYS = new Set(["", "none", "false"]);
/**
 * Plugin options come from JSON and are untyped at runtime. Reject values that
 * would break the keymap, the prediction deadline, or the tool-context switch,
 * and report each fallback instead of failing inside the TUI.
 */
function normalizeOptions(raw) {
    const source = raw !== null && typeof raw === "object" ? raw : {};
    const warnings = [];
    let acceptKey = exports.DEFAULT_OPTIONS.acceptKey;
    if (source.acceptKey !== undefined) {
        const value = typeof source.acceptKey === "string" ? source.acceptKey.trim() : "";
        if (value && !INVALID_KEYS.has(value.toLowerCase()))
            acceptKey = value;
        else
            warnings.push(`acceptKey must be a key name (got ${describe(source.acceptKey)}); using "${acceptKey}"`);
    }
    let showAcceptKey = exports.DEFAULT_OPTIONS.showAcceptKey;
    if (source.showAcceptKey !== undefined) {
        if (typeof source.showAcceptKey === "boolean")
            showAcceptKey = source.showAcceptKey;
        else
            warnings.push(`showAcceptKey must be a boolean (got ${describe(source.showAcceptKey)}); using ${showAcceptKey}`);
    }
    let timeoutMs = exports.DEFAULT_OPTIONS.timeoutMs;
    if (source.timeoutMs !== undefined) {
        const value = source.timeoutMs;
        if (typeof value === "number" && Number.isFinite(value) && value >= MIN_TIMEOUT_MS && value <= MAX_TIMEOUT_MS) {
            timeoutMs = Math.round(value);
        }
        else {
            warnings.push(`timeoutMs must be a number between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS} (got ${describe(value)}); using ${timeoutMs}`);
        }
    }
    let includeToolContext = exports.DEFAULT_OPTIONS.includeToolContext;
    if (source.includeToolContext !== undefined) {
        if (typeof source.includeToolContext === "boolean")
            includeToolContext = source.includeToolContext;
        else
            warnings.push(`includeToolContext must be a boolean (got ${describe(source.includeToolContext)}); using ${includeToolContext}`);
    }
    let autoSubmit = exports.DEFAULT_OPTIONS.autoSubmit;
    if (source.autoSubmit !== undefined) {
        if (typeof source.autoSubmit === "boolean")
            autoSubmit = source.autoSubmit;
        else
            warnings.push(`autoSubmit must be a boolean (got ${describe(source.autoSubmit)}); using ${autoSubmit}`);
    }
    let autoSubmitDelayMs = exports.DEFAULT_OPTIONS.autoSubmitDelayMs;
    if (source.autoSubmitDelayMs !== undefined) {
        const value = source.autoSubmitDelayMs;
        if (typeof value === "number" &&
            Number.isFinite(value) &&
            value >= MIN_AUTO_SUBMIT_DELAY_MS &&
            value <= MAX_AUTO_SUBMIT_DELAY_MS) {
            autoSubmitDelayMs = Math.round(value);
        }
        else {
            warnings.push(`autoSubmitDelayMs must be a number between ${MIN_AUTO_SUBMIT_DELAY_MS} and ${MAX_AUTO_SUBMIT_DELAY_MS} (got ${describe(value)}); using ${autoSubmitDelayMs}`);
        }
    }
    return {
        options: {
            acceptKey,
            showAcceptKey,
            timeoutMs,
            model: readString(source.model, "model", warnings),
            variant: readString(source.variant, "variant", warnings),
            includeToolContext,
            autoSubmit,
            autoSubmitDelayMs,
        },
        warnings,
    };
}
function readString(value, name, warnings) {
    if (value === undefined)
        return undefined;
    if (typeof value !== "string") {
        warnings.push(`${name} must be a string (got ${describe(value)}); ignoring it`);
        return undefined;
    }
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
}
function describe(value) {
    if (value === undefined)
        return "undefined";
    if (value === null)
        return "null";
    if (typeof value === "string")
        return JSON.stringify(value);
    return String(value);
}
