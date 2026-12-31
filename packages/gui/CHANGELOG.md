# Changelog

All notable changes to `opencode-next-prompt-gui` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.1] - 2026-12-31

Fixes for Desktop and Web hosts that send reduced session updates, and a bracketed accept-key prefix in the composer ghost text.

### Fixed

- **Reduced session updates**: `Sessions.Changed` accepts the host's reduced session record (`id`, `directory`, `title`, `busy`, `status`, `version`, `cost`), where `serverId` and `messagesVersion` may be absent. Session matching compares `serverId` only when both sides provide it, session events without a `serverId` still match the routed session, and the controller reads `messagesVersion` when present and falls back to `version`
- **Debug logging**: the shared core no longer reads host globals such as `globalThis` and `process`. The GUI half keeps debug logging off and has no environment toggle, with `console.debug` as its fallback sink

### Changed

- **Accept-key hint**: the composer ghost text prefixes the suggestion with the accept key in brackets (`[→] suggestion`) instead of the bare key (`→ suggestion`); `showAcceptKey: false` still omits the prefix, and a rebind in **Settings > Shortcuts** updates the displayed key

## [0.2.0] - 2026-12-27

Predictions now run on the focused root session with a strict JSON suggestion contract. This release removes the custom prediction model and agent overrides, `includeToolContext`, and `autoSubmit`; existing configurations that still set those keys keep working with the keys ignored.

### Added

- **Predictions on the source session**: each prediction posts `POST /api/session/{id}/generate` for the routed root session. The request carries the session's complete history, instructions, tools, model, agent, and variant, so its prompt prefix matches the next turn and the provider can reuse its prompt cache. No helper session is created or deleted, and the `/api/model` and `/api/agent` catalog requests are gone; each prediction's tokens and cost count toward the source session's totals
- **Strict JSON suggestion contract**: the model answers one JSON object `{"suggestion": "<message>"}` or `{"suggestion": null}`. The parser accepts only that object, trims the string, requires a non-empty value of at most 240 Unicode code points, rejects control characters and Unicode line separators, and caps the raw response at 64 KiB. A `null` suggestion, malformed output, or an oversized response leaves the turn without a suggestion
- **Prediction usage diagnostics**: the debug log records the generate call's input, output, reasoning, and cache read/write token counts plus cost, without message or tool text, through the shared `packages/core/src/usage.ts`

### Changed

- **Prediction prompt**: the instruction asks the model to predict the user's next message from the whole conversation, prefer operations on material the assistant already produced when the conversation supports it, keep the message to one line of at most 240 characters, and return the JSON object without calling tools. The embedded `<transcript>`, XML escaping, transcript budgets, code collapsing, tool facts, and the `NO_SUGGESTION` convention are gone
- **Eligibility**: only an idle root session is sampled; a routed session with `parentId` skips prediction and disables acceptance. `latestTurnHasReply` requires a non-empty assistant text reply after the latest user message with text
- **Options**: only `acceptKey`, `showAcceptKey`, and `timeoutMs` remain. `model`, `variant`, `includeToolContext`, `autoSubmit`, and `autoSubmitDelayMs` are ignored without warnings
- **Transport**: failed generate responses log the server's error message, and the generation counter still drops late results from an older prediction. The app owns request timeouts; there is no client-side abort
- **Privacy and accounting**: each prediction sends the session's complete history, tool output, and file contents to the session's own model and provider; its tokens and cost count toward the source session. The debug log records session identifiers, errors, and prediction usage; message and tool text are not logged

### Removed

- **Custom prediction models and agents**: model resolution, validation, variant auto-selection, the `model` and `variant` options, the `next-prompt` / `title` agent overrides, their warning and error toasts, and the `/api/model` and `/api/agent` catalog reads are removed. Predictions always use the session's own model, agent, and variant
- **Auto-submit option**: `autoSubmit` and `autoSubmitDelayMs` are removed, along with the unsupported-option warning toast and its `autoSubmit.unsupported` locale string. Suggestions are never sent automatically
- **Transcript compression and legacy parser**: conversation collection, tool facts, `includeToolContext`, the 170-character clause-cut parser, label and markdown stripping, and `NO_SUGGESTION` handling are removed. `packages/core/src/model.ts` and its tests are deleted

### Documentation

- Updated the user guide, install guide, prediction protocol, design, GUI host protocol, and README for the source-session request, strict JSON parser, remaining options, usage accounting, and removed features. The OpenCode Zen free-model restriction is no longer listed, the `autoSubmit` notes are gone, and a late prediction that still counts tokens toward the source session after its suggestion is discarded is documented

## [0.1.0] - 2026-12-21

First release of the standalone Desktop and Web package. It starts a new version line at `0.1.0`, replaces the desktop half of `opencode-next-prompt` 0.4.1, and requires OpenCode 2.6.6 or later.

### Added

- **Standalone Desktop and Web package**: `opencode-next-prompt-gui` exports `./gui-experimental` (`gui/plugin.toml`) and ships `gui/index.js` and `gui/locales/`. Install with `opencode plugin add opencode-next-prompt-gui`; OpenCode writes it to global `opencode.json(c)`, and the package requests `server-write`
- **Web and remote server support**: the manifest `os` list includes `web` alongside `linux`, `macos`, and `windows`. OpenCode 2.6.6+ loads the package in Desktop, Web, and Desktop connected to remote servers, isolated per server; the old documentation limits are removed
- **Package boundary checks**: `tools/check-packages.ts` verifies the tarball contains only the GUI files and no `dist/` or `tui.js`; `tools/smoke.ts` evaluates the GUI window bundle, manifest, version, and `accept` command

### Changed

- **Manifest and types**: the manifest targets Psychoscript GUI contract `1.22`, and GUI type checking uses the installed `@opencode/plugin/gui-experimental` declarations instead of the vendored `types/gui` tree; the `sync:gui-types` script is removed
- **Bundled GUI build**: `tools/build-gui.ts` copies the manifest and locales, injects the package version, and bundles `packages/gui/src/index.ts` with the shared core into CommonJS `packages/gui/gui/index.js`
- **Dependencies**: `@opencode/plugin` peer range requires `>= 2.6.6`; the manifest id remains `opencode-next-prompt`, the accept command remains `opencode-next-prompt.accept`, and `autoSubmit` remains terminal-only with the existing warning
- **Shared prediction core**: prompt construction, parser, suggestion state, model resolution, options, errors, and debug are bundled from `packages/core`, keeping prediction behavior aligned with the terminal half

### Documentation and CI

- **GUI documentation**: the package README is an npm landing page; INSTALL has per-package Desktop and Web steps, the migration table from `opencode-next-prompt` 0.4.1, Desktop and Web loading notes, and GUI troubleshooting; the GUI host contract lives in `packages/gui/docs/protocol.md` and the shared prediction rules in `docs/PROTOCOL.md`. The root README and `docs/README.md` map package-owned and shared documentation
- **Checks**: `check:docs` validates Markdown links and heading anchors across repository and package docs; CI and `prepublishOnly` run language, docs, type, format, test, build, smoke, and package-boundary checks
- **Release workflow**: the GitHub release workflow validates an `opencode-next-prompt-gui@X.Y.Z` tag against this package manifest, runs `prepublishOnly`, checks committed build outputs, and creates the GUI release from this `CHANGELOG.md` using `tools/release-notes.ts`
