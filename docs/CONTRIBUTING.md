# Contributing

This guide owns the contributor workflow. Product behavior and host protocol facts are in [User guide](SPEC.md) and [Protocol](PROTOCOL.md).

## Setup

```sh
bun install
```

The package targets OpenCode 2.5.1 or later for the terminal half and the Rune desktop with the Psychoscript GUI contract 1.21 or later for the desktop half. Do not add branches for older plugin APIs or the Electron desktop; `engines.opencode` and the peer dependency ranges express the floor.

Source, comments, tests, fixtures, docs, and user-visible strings must not contain Han characters or CJK punctuation. Keep new text in the existing English style; when code must recognize such input, use Unicode escapes instead of literal characters. `bun run check:language` scans the tree and CI runs it before type checking.

## Layout

| Path | Contents |
| --- | --- |
| `src/index.ts` | Terminal plugin definition, event subscriptions, decision point, accept command, and auto-submit dispatch. |
| `src/gui/` | Desktop window half, controller, transport, manifest source, and locales. |
| `src/state.ts` | Turn-keyed suggestion store and subscriptions. |
| `src/conversation.ts` | Message selection, budgets, prompt XML, turn key, and output parser. |
| `src/model.ts` | Model resolution, validation, and variant selection. |
| `src/options.ts` | Runtime option normalization and warnings. |
| `src/predict.ts` | Terminal helper-session transport. |
| `src/ui.ts`, `src/editor.ts` | Placeholder rendering, prompt mode, and structural editor access. |
| `src/auto-submit.ts` | Inactivity timer. |
| `src/debug.ts`, `src/debug-node.ts` | Platform-neutral logging and the terminal file sink. |
| `test/` | Integration tests for the terminal and desktop halves. |
| `tools/build.ts`, `tools/build-gui.ts`, `tools/smoke.ts` | Build and package smoke checks. |
| `script/check-language.ts` | Rejects Han characters and CJK punctuation in the tree. |
| `script/sync-gui-types.ts` | Refreshes vendored Psychoscript declarations from an OpenCode checkout. |
| `types/gui/` | Vendored `opencode.d.ts`, `plugin.schema.json`, and `types/plugin.d.ts`; not published. |
| `dist/`, `gui/` | Committed build outputs; do not edit by hand. |

Shared modules under `src/` must not import `node:fs` or `solid-js`. The desktop bundle evaluates them without a filesystem or the TUI's reactive runtime; the terminal file sink lives in `src/debug-node.ts`, and the desktop half falls back to `console.debug`.

## Commands

| Command | Purpose |
| --- | --- |
| `bun run check` | `tsc --noEmit` for the terminal/shared sources and `tsc -p tsconfig.gui.json --noEmit` for the desktop half. |
| `bun run check:language` | Reject Han characters and CJK punctuation in tracked text. |
| `bun run test` | `bun test --conditions=browser`; the browser condition resolves Solid's browser build for the TUI host modules. |
| `bun run compile` | Rebuild `dist/` and `gui/` from `src/`. |
| `bun run smoke` | Load the built entrypoints, evaluate the desktop half the way the app does, and check the manifest and version. |
| `bun run format` | Prettier for `src`, `test`, `tools`, `script`, and `tsconfig.gui.json`. |
| `bun run format:check` | Check formatting without writing. |
| `bun run sync:gui-types` | Copy Psychoscript declarations from an OpenCode checkout. |

`dist/` and `gui/` are committed so a Git install works without a build step. CI runs `bun run compile` and fails when the committed output differs; run `bun run compile` after changing source and commit the regenerated files.

## Build

`tools/build.ts` transpiles the top-level `src/*.ts` files to `dist/`, rewrites relative `.ts` imports to `.js`, and emits declarations. It does not descend into `src/gui/`; that folder is compiled separately.

`tools/build-gui.ts` removes `gui/`, copies `src/gui/plugin.toml` with the `package.json` version, copies `src/gui/locales/`, and runs `tsc -p tsconfig.gui.json`. The result is CommonJS under `gui/`, including `gui/plugin.toml`, `gui/gui/index.js`, `gui/gui/controller.js`, `gui/gui/predict.js`, `gui/options.js`, and `gui/locales/en.json`. The app evaluates `gui/gui/index.js` with its own `require` for `@opencode/plugin` and relative modules; `src/gui/index.ts` uses `import plugin = require("@opencode/plugin")` so the emitted module keeps that shape.

`tools/smoke.ts` imports `dist/index.js` and `tui.js`, checks the terminal plugin id and `setup`, reads `gui/plugin.toml`, checks the `./gui-experimental` export and the injected version, evaluates the desktop half with stub services, and checks the registered `accept` command.

## Tests

Tests are integration-oriented and treat each half as a black box. `test/plugin.test.ts` drives the terminal plugin through a fake context: events, slots, keymap layers, editor shapes, dialogs, queued messages, model catalogs, and helper calls. `test/gui.test.ts` drives the desktop controller through fake `Sessions`, `Server`, `Composer`, signals, and services. `test/conversation.test.ts`, `test/model.test.ts`, and `test/options.test.ts` cover the shared core directly.

Add a test at the behavior level when changing eligibility, invalidation, acceptance, placeholder restoration, model selection, or prompt/output shaping. Do not assert on private state or subscribe to the store to reconstruct what the host would see; assert on the host calls and visible output.

The terminal tests set `NEXT_PROMPT_DEBUG` and a temporary debug file so swallowed prediction errors surface. They use structural editor lookalikes rather than `@opentui/core` instances, because the plugin must work against the host's separate copy of the package.

## Host coupling

The terminal half depends on host shapes that are not a public slot contract:

- the prompt is a multi-line textarea with a writable string placeholder; a single-line `InputRenderable` carries `maxLength` and must be rejected;
- the keymap layer is registered from the `app` slot, because `context.keymap.layer` needs a live Solid owner inside the component tree;
- shell mode is read from the `prompt.footer` input, not from the keymap mode;
- the decision point mirrors the session view's permission scope: a child checks its own permission, a root checks its family;
- acceptance and auto-submit share the decision-point gate, but only acceptance checks keymap mode `base`.

The desktop half depends on contract 1.21, `server-write`, the window services listed in [Protocol](PROTOCOL.md#desktop-services), and the command id prefix `<plugin>.<id>`. The app loads package GUI plugins from its own local server; remote-server and web-build behavior must not be claimed as supported.

Changing a shared module requires checking both host adapters. A change to the prompt, store, or model resolver that only runs in tests is not enough.

## GUI types

`types/gui/` is a vendored copy of the upstream `packages/desktop/plugins` declarations. Refresh it with:

```sh
bun run sync:gui-types
```

The script defaults to `../upstream/opencode/packages/desktop/plugins` and accepts `OPENCODE_GUI_TYPES` as the directory of an OpenCode checkout. The published `@opencode/plugin` does not ship these declarations yet; the copy exists for type checking and editor support and is excluded from the package.

## Release

1. Bump `package.json` and add the release section to `docs/CHANGELOG.md`; move the desktop work out of Unreleased when it ships.
2. Run `bun run check:language && bun run check && bun run format:check && bun run test && bun run compile && bun run smoke`.
3. Commit the regenerated `dist/` and `gui/` with the source and docs.
4. Tag `vX.X.X`.
5. Run `npm publish`.

The desktop manifest's version is injected from `package.json` by `tools/build-gui.ts`; `tools/smoke.ts` rejects a version mismatch. `npm pack --dry-run` lists the published files. The npm package includes `dist`, `gui`, `tui.js`, `README.md`, and `LICENSE`; `docs/` and the vendored `types/gui/` declarations are repository-only.

## CI

The workflow runs `bun install --frozen-lockfile`, `bun run check:language`, `bun run check`, `bun run format:check`, `bun run test`, `bun run compile`, a check that `dist` and `gui` are unchanged, `bun run smoke`, and `npm pack --dry-run`. A pull request that changes source without rebuilding the committed outputs fails the diff check.

## Documentation

README is the product entry. `docs/SPEC.md` owns user-visible behavior, `docs/INSTALL.md` owns procedures, `docs/DESIGN.md` owns architecture, `docs/PROTOCOL.md` owns host interfaces and field schemas, and `docs/CHANGELOG.md` owns version history. Put a fact in one home and link to it from the others. When changing behavior, update the owning document and the tests together.
