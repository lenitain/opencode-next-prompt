# Changelog

All notable changes to `opencode-next-prompt-tui` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-21

First release of the standalone terminal package. It starts a new version line at `0.1.0`, replaces the terminal half of `opencode-next-prompt` 0.4.1, and requires OpenCode 2.6.6 or later.

### Added

- **Standalone terminal package**: `opencode-next-prompt-tui` exports `./tui` and ships `dist/index.js`, `dist/index.d.ts`, and `tui.js`. Install with `opencode plugin add opencode-next-prompt-tui`; OpenCode writes it to `~/.config/opencode/cli.json`, and the terminal half stays active against remote servers
- **Package boundary checks**: `tools/check-packages.ts` verifies the tarball contains only the terminal files and no `gui/` or `plugin.toml`; `tools/smoke.ts` loads the built terminal entrypoint and checks the plugin id and export shape

### Changed

- **Bundled terminal build**: `tools/build.ts` bundles `packages/tui/src/index.ts` with the shared core into ESM `packages/tui/dist/index.js` and writes the single entry declaration `packages/tui/dist/index.d.ts`
- **Dependencies**: `@opencode/plugin` and `@opencode/client` updated to 2.6.6; `@opentui/core` and `@opentui/solid` updated to 0.9.18; `engines.opencode` and peer dependency ranges require `>= 2.6.6` / `>= 0.9.18`. The terminal plugin API is unchanged, and structural editor compatibility remains covered by tests
- **Shared prediction core**: prompt construction, parser, suggestion state, model resolution, options, errors, and debug are bundled from `packages/core`, keeping prediction behavior aligned with the GUI half
- **Stable plugin identity**: the plugin id remains `opencode-next-prompt`, the accept command remains `opencode-next-prompt.accept`, and `autoSubmit` remains supported only in the terminal package

### Documentation and CI

- **Terminal documentation**: the package README is an npm landing page; INSTALL has per-package terminal steps, the migration table from `opencode-next-prompt` 0.4.1, and terminal troubleshooting; the terminal host contract lives in `packages/tui/docs/protocol.md` and the shared prediction rules in `docs/PROTOCOL.md`. The root README and `docs/README.md` map package-owned and shared documentation
- **Checks**: `check:docs` validates Markdown links and heading anchors across repository and package docs; CI and `prepublishOnly` run language, docs, type, format, test, build, smoke, and package-boundary checks
- **Release workflow**: the GitHub release workflow validates an `opencode-next-prompt-tui@X.Y.Z` tag against this package manifest, runs `prepublishOnly`, checks committed build outputs, and creates the terminal release from this `CHANGELOG.md` using `tools/release-notes.ts`
