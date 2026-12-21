# Changelog

All notable changes to `opencode-next-prompt-gui` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
