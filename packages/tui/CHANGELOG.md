# Changelog

All notable changes to `opencode-next-prompt-tui` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-27

Predictions now run on the focused root session with a strict JSON suggestion contract. This release removes the custom prediction model and agent overrides, `includeToolContext`, and `autoSubmit`; existing configurations that still set those keys keep working with the keys ignored.

### Added

- **Predictions on the source session**: each prediction calls `session.generate` on the focused root session. The request carries the session's complete history, instructions, tools, model, agent, and variant, so its prompt prefix matches the next turn and the provider can reuse its prompt cache. No helper session is created or deleted, and each prediction's tokens and cost count toward the source session's totals
- **Strict JSON suggestion contract**: the model answers one JSON object `{"suggestion": "<message>"}` or `{"suggestion": null}`. The parser accepts only that object, trims the string, requires a non-empty value of at most 240 Unicode code points, rejects control characters and Unicode line separators, and caps the raw response at 64 KiB. A `null` suggestion, malformed output, or an oversized response leaves the turn without a suggestion
- **Prediction usage diagnostics**: the debug log records the generate call's input, output, reasoning, and cache read/write token counts plus cost, without message or tool text, through the shared `packages/core/src/usage.ts`

### Changed

- **Prediction prompt**: the instruction asks the model to predict the user's next message from the whole conversation, prefer operations on material the assistant already produced when the conversation supports it, keep the message to one line of at most 240 characters, and return the JSON object without calling tools. The embedded `<transcript>`, XML escaping, transcript budgets, code collapsing, tool facts, and the `NO_SUGGESTION` convention are gone
- **Eligibility**: only an idle root session is sampled; child/subagent sessions are skipped, and permission and form checks cover the root's family. `latestTurnHasReply` requires a non-empty assistant text reply after the latest user message with text
- **Options**: only `acceptKey`, `showAcceptKey`, and `timeoutMs` remain. `model`, `variant`, `includeToolContext`, `autoSubmit`, and `autoSubmitDelayMs` are ignored without warnings
- **Privacy and accounting**: each prediction sends the session's complete history, tool output, and file contents to the session's own model and provider; its tokens and cost count toward the source session. The debug log records session identifiers, errors, and prediction usage; message and tool text are not logged

### Removed

- **Custom prediction models and agents**: model resolution, validation, variant auto-selection, the `model` and `variant` options, the `next-prompt` / `title` agent overrides, and their warning and error toasts are removed. Predictions always use the session's own model, agent, and variant
- **Auto-submit**: the `autoSubmit` and `autoSubmitDelayMs` options, the inactivity timer, the keypress/paste cancel handlers, and the `prompt.submit` dispatch are removed. Suggestions are never sent automatically
- **Transcript compression and legacy parser**: conversation collection, tool facts, `includeToolContext`, the 170-character clause-cut parser, label and markdown stripping, and `NO_SUGGESTION` handling are removed. `packages/core/src/model.ts`, `packages/tui/src/auto-submit.ts`, and their tests are deleted

### Documentation

- Updated the user guide, install guide, prediction protocol, design, terminal protocol, and README for the source-session request, strict JSON parser, remaining options, usage accounting, and removed features. The OpenCode Zen free-model restriction is no longer listed, the `autoSubmit` notes are gone, and a late prediction that still counts tokens toward the source session after its suggestion is discarded is documented

## [0.1.0] - 2026-12-21

First release of the standalone terminal package. It starts a new version line at `0.1.0`, replaces the terminal half of `opencode-next-prompt` 0.4.1, and requires OpenCode 2.6.6 or later.

### Added

- **Standalone terminal package**: `opencode-next-prompt-tui` exports `./tui` and ships `dist/index.js`, `dist/index.d.ts`, and `tui.js`. Install with `opencode plugin add opencode-next-prompt-tui`; OpenCode writes it to `~/.config/opencode/cli.json`, and the terminal half stays active against remote servers
- **Package boundary checks**: `tools/check-packages.ts` verifies the tarball contains only the terminal files and no `gui/` or `plugin.toml`; `tools/smoke.ts` loads the built terminal entrypoint and checks the plugin id and export shape

### Changed

- **Bundled terminal build**: `tools/build.ts` bundles `packages/tui/src/index.ts` with the shared core into ESM `packages/tui/dist/index.js` and writes the single entry declaration `packages/tui/dist/index.d.ts`
- **Dependencies**: `@opencode/plugin` and `@opencode/client` updated to 2.6.6; `@opentui/core` and `@opentui/solid` updated to 0.9.19; `engines.opencode` and peer dependency ranges require `>= 2.6.6` / `>= 0.9.19`. The terminal plugin API is unchanged, and structural editor compatibility remains covered by tests
- **Shared prediction core**: prompt construction, parser, suggestion state, model resolution, options, errors, and debug are bundled from `packages/core`, keeping prediction behavior aligned with the GUI half
- **Stable plugin identity**: the plugin id remains `opencode-next-prompt`, the accept command remains `opencode-next-prompt.accept`, and `autoSubmit` remains supported only in the terminal package

### Documentation and CI

- **Terminal documentation**: the package README is an npm landing page; INSTALL has per-package terminal steps, the migration table from `opencode-next-prompt` 0.4.1, and terminal troubleshooting; the terminal host contract lives in `packages/tui/docs/protocol.md` and the shared prediction rules in `docs/PROTOCOL.md`. The root README and `docs/README.md` map package-owned and shared documentation
- **Checks**: `check:docs` validates Markdown links and heading anchors across repository and package docs; CI and `prepublishOnly` run language, docs, type, format, test, build, smoke, and package-boundary checks
- **Release workflow**: the GitHub release workflow validates an `opencode-next-prompt-tui@X.Y.Z` tag against this package manifest, runs `prepublishOnly`, checks committed build outputs, and creates the terminal release from this `CHANGELOG.md` using `tools/release-notes.ts`
