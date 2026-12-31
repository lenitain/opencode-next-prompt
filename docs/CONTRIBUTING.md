# Contributing

This guide owns the contributor workflow. Product behavior is in [User guide](SPEC.md); shared protocol facts are in [Prediction protocol](PROTOCOL.md); host interfaces are in the [Terminal host protocol](../packages/tui/docs/protocol.md) and [GUI host protocol](../packages/gui/docs/protocol.md).

## Setup

```sh
bun install
```

The repository ships two packages from one workspace. Both target OpenCode 2.6.6 or later; the GUI package targets the Rune desktop and Web with the Psychoscript GUI contract 1.22 or later. Do not add branches for older plugin APIs or the Electron desktop; `engines.opencode` and the peer dependency ranges express the floor.

Source, comments, tests, fixtures, docs, and user-visible strings must not contain Han characters or CJK punctuation. Keep new text in the existing English style; when code must recognize such input, use Unicode escapes instead of literal characters. `bun run check:language` scans the tree and CI runs it before type checking. Build outputs restore those escapes because Bun's bundler prints the decoded characters.

## Layout

| Path | Contents |
| --- | --- |
| `packages/core/src/state.ts` | Turn-keyed suggestion store and subscriptions. |
| `packages/core/src/conversation.ts` | Prediction prompt, turn key, reply check, and output parser. |
| `packages/core/src/options.ts` | Runtime option normalization and warnings. |
| `packages/core/src/usage.ts` | Prediction usage summary for diagnostics. |
| `packages/core/src/errors.ts` | Error text extraction. |
| `packages/tui/src/index.ts` | Terminal plugin definition, event subscriptions, decision point, and accept command. |
| `packages/tui/src/predict.ts` | Terminal `session.generate` transport. |
| `packages/tui/src/ui.ts`, `packages/tui/src/editor.ts` | Placeholder rendering, prompt mode, and structural editor access. |
| `packages/tui/src/debug-node.ts`, `packages/core/src/debug.ts` | Terminal file sink and platform-neutral logging. |
| `packages/gui/src/` | GUI window half, controller, transport, manifest source, and locales. |
| `packages/core/test/`, `packages/tui/test/`, `packages/gui/test/` | Integration tests for the shared core, terminal half, and GUI half. |
| `tools/build.ts`, `tools/build-gui.ts` | Build the TUI and GUI packages from the workspace sources. |
| `tools/smoke.ts`, `tools/check-packages.ts` | Load built entrypoints and verify npm tarball boundaries. |
| `tools/check-docs.ts` | Verify local Markdown links and heading anchors. |
| `tools/release-notes.ts` | Build a package-specific GitHub release body for a package tag from its manifest and changelog entry. |
| `script/check-language.ts` | Rejects Han characters and CJK punctuation in the tree. |
| `packages/tui/dist/`, `packages/gui/gui/` | Committed build outputs; do not edit by hand. |
| `packages/tui/tui.js` | Local-directory entrypoint for the terminal package. |
| `packages/tui/README.md`, `packages/gui/README.md` | Per-package npm landing pages. |
| `packages/tui/CHANGELOG.md`, `packages/gui/CHANGELOG.md` | Per-package release histories. |
| `packages/tui/docs/protocol.md`, `packages/gui/docs/protocol.md` | Per-package host protocol references. |
| `docs/README.md` | Documentation index and reader map. |
| `docs/history/CHANGELOG-pre-split.md` | Predecessor package history through 0.4.1. |
| `CHANGELOG.md` | Index linking the package changelogs and pre-split history. |

Shared modules under `packages/core/src/` must not import `node:fs` or `solid-js` or read host globals such as `globalThis` and `process`. The GUI bundle evaluates them without a filesystem, the TUI's reactive runtime, or Node globals; the terminal file sink and `NEXT_PROMPT_DEBUG` lookup live in `packages/tui/src/debug-node.ts`, and the GUI half keeps debug logging off with `console.debug` as its fallback sink. `@opencode/client` imports in shared modules are type-only.

## Commands

| Command | Purpose |
| --- | --- |
| `bun run check` | `tsc --noEmit` for the shared/TUI sources and `tsc -p packages/gui/tsconfig.json --noEmit` for the GUI half. |
| `bun run check:language` | Reject Han characters and CJK punctuation in tracked text. |
| `bun run check:docs` | Verify local Markdown links and heading anchors across all repository and package Markdown files. |
| `bun run check:packages` | Run `npm pack --dry-run --json` for both packages and assert each tarball contains only its own half. |
| `bun run test` | `bun test --conditions=browser`; the browser condition resolves Solid's browser build for the TUI host modules. |
| `bun run compile` | Rebuild `packages/tui/dist/` and `packages/gui/gui/` from the workspace sources. |
| `bun run smoke` | Load both built entrypoints, evaluate the GUI half the way the app does, and check the manifest, contract, exports, and version. |
| `bun run format` | Prettier for package sources, tests, tools, scripts, and `packages/gui/tsconfig.json`. |
| `bun run format:check` | Check formatting without writing. |

`packages/tui/dist/` and `packages/gui/gui/` are committed so a Git install works without a build step. CI runs `bun run compile` and fails when the committed output differs; run `bun run compile` after changing source and commit the regenerated files.

## Build

`tools/build.ts` bundles `packages/tui/src/index.ts` with the shared core into `packages/tui/dist/index.js` (ESM), marks the OpenCode and OpenTUI host modules external, writes `packages/tui/dist/index.d.ts` for the `./tui` export, and restores CJK punctuation escapes for the language check.

`tools/build-gui.ts` removes `packages/gui/gui/`, copies `packages/gui/src/plugin.toml` with the version from `packages/gui/package.json`, copies `packages/gui/src/locales/`, and bundles `packages/gui/src/index.ts` with the shared core into `packages/gui/gui/index.js` as CommonJS. `@opencode/plugin` stays external and is required by the app's own `require`; the bundle has no other runtime import. `packages/gui/src/index.ts` uses `import plugin = require("@opencode/plugin")` so the emitted module keeps the host's `defineWindow` shape.

GUI authoring declarations come from the installed `@opencode/plugin` package under `gui-experimental/`; `packages/gui/tsconfig.json` points at them and at the shared core sources.

`tools/smoke.ts` imports `packages/tui/dist/index.js` and `packages/tui/tui.js`, checks the terminal plugin id and `setup`, reads `packages/gui/gui/plugin.toml`, checks the `./gui-experimental` export and injected version, evaluates the GUI half with stub services, and checks the registered `accept` command. `tools/check-packages.ts` checks that the TUI tarball has no `gui/` or `plugin.toml` and the GUI tarball has no `dist/` or `tui.js`.

## Tests

Tests are integration-oriented and treat each half as a black box. `packages/tui/test/plugin.test.ts` drives the terminal plugin through a fake context: events, slots, keymap layers, editor shapes, dialogs, queued messages, and `session.generate` calls. `packages/gui/test/gui.test.ts` drives the GUI controller through fake `Sessions`, `Server`, `Composer`, signals, and services. `packages/core/test/conversation.test.ts` and `options.test.ts` cover the shared core directly.

Add a test at the behavior level when changing eligibility, invalidation, acceptance, placeholder restoration, the prompt, or output shaping. Do not assert on private state or subscribe to the store to reconstruct what the host would see; assert on the host calls and visible output.

The terminal tests call `setDebugEnabled(true)` and set a temporary debug file so swallowed prediction errors surface. They use structural editor lookalikes rather than `@opentui/core` instances, because the plugin must work against the host's separate copy of the package.

## Host coupling

The terminal half depends on host shapes that are not a public slot contract; the [Terminal host protocol](../packages/tui/docs/protocol.md) records the full interface:

- the prompt is a multi-line textarea with a writable string placeholder; a single-line `InputRenderable` carries `maxLength` and must be rejected;
- the keymap layer is registered from the `app` slot, because `context.keymap.layer` needs a live Solid owner inside the component tree;
- shell mode is read from the `prompt.footer` input, not from the keymap mode;
- the decision point accepts only an idle root session (no `parentID`); child/subagent sessions are skipped, and permission/form checks cover a root's whole family, matching the session view;
- acceptance checks the decision-point gate and keymap mode `base`.

The GUI half depends on contract 1.22, `server-write`, the window services listed in the [GUI host protocol](../packages/gui/docs/protocol.md#gui-services), the command id prefix `<plugin>.<id>`, and the manifest `os` platform gate (including `web` for the browser build). OpenCode Desktop and Web load package GUI plugins from the connected server, including remote servers, isolated per server.

Changing a shared module requires checking both host adapters. A change to the prompt, store, or parser that only runs in tests is not enough.

## Release

Releasing is the repository author's task. Contributors must not edit `packages/tui/CHANGELOG.md`, `packages/gui/CHANGELOG.md`, or `CHANGELOG.md`, and must not create, move, delete, or push tags.

Publish both packages together with the same version. Mark the old `opencode-next-prompt` package deprecated on npm; it no longer receives updates.

Both packages start a new version line at `0.1.0`. `opencode-next-prompt` 0.4.1 and earlier is their predecessor; npm does not rename a published package, so the old package stays on npm as deprecated.

Before tagging:

1. Set the same version in `packages/tui/package.json` and `packages/gui/package.json`.
2. Add one release entry to each package's own changelog, using the heading format `## [X.Y.Z] - YYYY-MM-DD`:
   - `packages/tui/CHANGELOG.md`
   - `packages/gui/CHANGELOG.md`

   Each entry describes that package's changes. Shared changes that affect both packages appear in both files. The `0.1.0` entries record the split from `opencode-next-prompt` 0.4.1 and the new version line so readers do not read `0.1.0` as a downgrade.
3. Run `bun run prepublishOnly` and commit `packages/tui/dist/` and `packages/gui/gui/` with the source and docs.
4. Tag each package with its name and version (`opencode-next-prompt-tui@X.Y.Z` and `opencode-next-prompt-gui@X.Y.Z`) and push both tags. Each tag triggers the [release workflow](../.github/workflows/release.yml), which verifies the tag against its package manifest, runs `prepublishOnly`, checks the committed build outputs, and creates a GitHub release for that package. `tools/release-notes.ts` reads the tagged package's own `CHANGELOG.md` entry.
5. Publish both packages to npm at the same version and mark `opencode-next-prompt` as deprecated. npm publishing stays a manual release step; the GitHub workflow does not publish packages.

## CI

The workflow runs `bun install --frozen-lockfile`, `bun run check:language`, `bun run check:docs`, `bun run check`, `bun run format:check`, `bun run test`, `bun run compile`, a check that `packages/tui/dist` and `packages/gui/gui` are unchanged, `bun run smoke`, and `bun run check:packages`. A pull request that changes source without rebuilding the committed outputs fails the diff check.

## Documentation

Documentation is split by ownership. Package artifacts stay in the package directory, and cross-package guides live under `docs/`. [docs/README.md](README.md) is the reader-facing index. Each fact has one authoritative home; other documents link to it.

| Document | Audience | Owns |
| --- | --- | --- |
| `README.md` | Repository visitor | Product overview, package matrix, quick install, and documentation map. |
| `CHANGELOG.md` | Repository visitor | Index linking the two package changelogs and the pre-split history. |
| `packages/tui/README.md`, `packages/gui/README.md` | npm visitor | Install command, minimal configuration, and links to full documentation for one package. |
| `packages/tui/CHANGELOG.md`, `packages/gui/CHANGELOG.md` | Package users | Release history for one package; headings are `## [X.Y.Z] - YYYY-MM-DD`. |
| `packages/tui/docs/protocol.md`, `packages/gui/docs/protocol.md` | Plugin author or contributor | Host-specific interfaces and transport rules for that package. |
| `docs/README.md` | Everyone | Documentation index and map of reader responsibilities. |
| `docs/SPEC.md` | User | User-visible behavior, option effects, privacy, and limits. |
| `docs/INSTALL.md` | User or operator | Requirements, installation, configuration, migration, verification, upgrade, uninstall, and troubleshooting for both packages. |
| `docs/DESIGN.md` | Contributor | Shared architecture, adapter boundaries, state machine, and failure mapping. |
| `docs/PROTOCOL.md` | Plugin author or contributor | Shared suggestion state, prompt format, output parser, option schema, and version and security rules. |
| `docs/CONTRIBUTING.md` | Contributor | Workspace layout, commands, build, tests, documentation ownership, and release. |
| `docs/history/CHANGELOG-pre-split.md` | Everyone | History of the predecessor package through 0.4.1. |

Use relative links inside the repository. Package READMEs use absolute GitHub links because npm renders only the package folder; the documentation checker validates both forms against the workspace. When changing behavior, update the owning document and the tests together.
