let sink;
/** Replaces the destination for debug lines; undefined restores the console. */
export function setDebugSink(next) {
    sink = next;
}
/** Whether debug logging is enabled by the environment or a test. */
export function debugEnabled() {
    const globalFlag = globalThis.NEXT_PROMPT_DEBUG;
    if (globalFlag)
        return true;
    if (typeof process === "undefined")
        return false;
    return Boolean(process.env?.NEXT_PROMPT_DEBUG);
}
function stringify(extra) {
    if (extra === undefined)
        return "";
    if (typeof extra === "string")
        return extra;
    try {
        return JSON.stringify(extra);
    }
    catch {
        return String(extra);
    }
}
export function debug(message, extra) {
    if (!debugEnabled())
        return;
    const detail = stringify(extra);
    const line = `${new Date().toISOString()} ${message}${detail ? ` ${detail}` : ""}\n`;
    try {
        if (sink) {
            sink(line);
            return;
        }
        // The TUI captures console output; the desktop keeps it in the window console.
        console.debug(`[opencode-next-prompt] ${line.trimEnd()}`);
    }
    catch {
        // Never let diagnostics break the plugin.
    }
}
