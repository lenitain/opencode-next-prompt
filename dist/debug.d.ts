/**
 * Debug logging shared by the terminal and desktop plugins.
 *
 * The TUI installs a file sink in `debug-node.ts`; the desktop bundle has no
 * filesystem access, so it falls back to the window's console. Enable either
 * with `NEXT_PROMPT_DEBUG=1` (or the globalThis flag used by tests).
 */
export type DebugSink = (line: string) => void;
/** Replaces the destination for debug lines; undefined restores the console. */
export declare function setDebugSink(next: DebugSink | undefined): void;
/** Whether debug logging is enabled by the environment or a test. */
export declare function debugEnabled(): boolean;
export declare function debug(message: string, extra?: unknown): void;
