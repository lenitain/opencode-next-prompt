# Contributing

## Setup

```sh
bun install
```

## Supported versions

The plugin targets the latest OpenCode only: 2.5.1 or later for the terminal half, and the Rune desktop with the Psychoscript GUI contract 1.21 or later for the desktop half. Do not add branches for older plugin APIs or the Electron desktop; the peer ranges and `engines.opencode` express this floor.

## Commands

```sh
bun run check        # tsc for the TUI/shared sources and for the GUI half
bun run test         # bun:test (browser conditions for the TUI's Solid host modules)
bun run compile      # rebuild dist/ and gui/ from src/
bun run smoke        # load the built entrypoints and validate the desktop manifest
bun run format       # prettier
bun run format:check
bun run sync:gui-types  # refresh types/gui from an OpenCode checkout
```

`dist/` and `gui/` are committed so git installs work without a build step. CI rebuilds them and fails if the committed output differs; do not edit either by hand.

The desktop half is built by `tools/build-gui.ts`: it copies `src/gui/plugin.toml` into `gui/plugin.toml` with the package version, copies `src/gui/locales/`, and runs `tsc -p tsconfig.gui.json` to emit CommonJS under `gui/`.

## Release

Bump `package.json` and `CHANGELOG.md`, run `bun run check && bun run format:check && bun run test && bun run compile && bun run smoke`, commit the regenerated `dist/` and `gui/`, tag `vX.X.X`, then `npm publish`. The desktop manifest's version is injected from `package.json` by the build.

## How it works

A prediction is made when the session is idle, no permission or form dialog is waiting, and no message is queued. Typing, focus changes, and shell mode do not cancel it: they only keep the suggestion from being drawn, because they are visibility concerns, not decisions about the message. The call is aborted only when the turn changes (a new execution, revert, compaction, or session switch). Accepting only fills the input; deleting the text reveals the same suggestion again.

The context is the decision situation, not a flat transcript slice:

- the recent exchange, with the latest assistant reply kept at full fidelity — its ending (the question, proposal, or result the user is about to answer) always survives the budget
- older assistant turns reduced to their final prose paragraph; past user messages keep more detail than past assistant messages
- fenced code collapsed to a `[code: N lines, language]` fact
- the last completed tool's name and outcome, plus its input/output only when `includeToolContext` is enabled

One call runs in a disposable, tool-denied child session beneath the active session. The child inherits the active session's exact location — including its workspace — so project-scoped providers and models resolve, while deny-all permissions strip tools, skills, and MCP instructions from the request. The call does not write to session history, so the main conversation is never modified, and the helper session is removed after the call. There is no retry and no fallback path: a failed or timed-out call produces no suggestion for that turn.

## Implementation notes and risks

- The terminal prompt has no plugin slot for an inline hint, so the TUI suggestion is written into the input placeholder. This relies on OpenTUI's placeholder semantics and structural editor detection; a host UI change can break it.
- The desktop half is a Psychoscript window plugin: `gui/plugin.toml` declares contract 1.21, `entry = "gui/index.js"`, the desktop platforms, and the `server-write` capability. The app evaluates `gui/gui/index.js` with its own `require` for `@opencode/plugin` and relative modules.
- The desktop suggestion is inline ghost text (`Composer.SetGhostText`), not a composer pill. The accept command is published as `opencode-next-prompt.accept`, listed in the palette and Settings > Shortcuts, and is enabled only while a suggestion is ready, the composer is empty, and the session is idle.
- Desktop predictions call `POST /api/session`, `POST /api/session/{id}/generate`, and `DELETE /api/session/{id}` through `Server.RequestAsync`; the helper session is created beneath the routed session and removed in `finally`. There is no client-side abort, so a request whose create response never arrives may leave a helper behind; a generation counter drops late results.
- The desktop model chain reads `/api/model`, `/api/agent`, and `Session.providerId/modelId/variant`, then feeds them to the same `resolvePredictionModel` as the terminal (options, next-prompt agent, title agent, session model, and variant selection).
- `types/gui/` is a vendored copy of the upstream `packages/desktop/plugins` declarations (`opencode.d.ts`, `types/plugin.d.ts`, `plugin.schema.json`). Refresh it with `bun run sync:gui-types`; it defaults to `../upstream/opencode` and can be pointed elsewhere with `OPENCODE_GUI_TYPES`. It is not published.
- The browser (web) build of OpenCode Desktop runs built-in GUI plugins only; a package from `opencode.json(c)` does not load its GUI half there. Do not claim web GUI support.
- `src/debug.ts` is platform-neutral; `src/debug-node.ts` installs the TUI file sink, and the desktop half falls back to `console.debug`. Do not import `node:fs` from shared modules used by the desktop half.
- `bun test` runs with `--conditions=browser` so host modules that depend on Solid resolve the browser build under Bun. The desktop half itself has no Solid dependency.
- Shell mode is a field inside the prompt component, not a keymap mode: `!` changes it while the keymap stays in `base`. The plugin reads `mode` from the `prompt.footer` slot input; a host that stops publishing that input would let the suggestion show and accept in shell mode.
- Accepting and auto-submit share one decision-point check (idle session, no permission or form dialog in the sessions the view shows, no queued message). A focused multi-line textarea is not enough to identify the prompt: permission rejection and form answers are textareas in `base` mode too.
- The terminal keymap layer must be registered from the `app` slot render: `context.keymap.layer` resolves through `useContext`, so it needs a live solid owner inside the component tree.
- Both clients resolve the prediction model in `src/model.ts` from their own catalog: `Context.data` in the terminal, and `/api/model` plus `/api/agent` in the desktop. Every configured model is validated and reported with a toast instead of running a silently wrong prediction.
