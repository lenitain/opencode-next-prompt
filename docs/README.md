# Documentation

This index lists the canonical documentation and the package-owned files. Each fact has one authoritative home; other documents link to it.

## Start here

- [Install and operate](INSTALL.md): choose a package, install, migrate, upgrade, and troubleshoot.
- [User guide](SPEC.md): behavior, options, privacy, and limits.
- [Release history](#release-history): changelogs for each npm package.

## Documents

| Document | Audience | Owns |
| --- | --- | --- |
| [User guide](SPEC.md) | User | What the plugin shows, how to accept suggestions, options, privacy, and limits. |
| [Install and operate](INSTALL.md) | User or operator | Requirements, installation, configuration, old-package migration, verification, upgrades, uninstallation, and troubleshooting. |
| [Design](DESIGN.md) | Contributor | Shared core, adapter boundaries, state machine, context construction, model resolution, and failure mapping. |
| [Prediction protocol](PROTOCOL.md) | Plugin author or contributor | Shared suggestion state, prompt format, output parser, option schema, and version and security rules. |
| [Terminal host protocol](../packages/tui/docs/protocol.md) | Terminal plugin author or contributor | Terminal context, events, slots and keymap, placeholder contract, and session calls. |
| [GUI host protocol](../packages/gui/docs/protocol.md) | GUI plugin author or contributor | Psychoscript manifest, services, accept command, HTTP calls, and server events. |
| [Contributing](CONTRIBUTING.md) | Contributor | Workspace layout, build, tests, host coupling, documentation ownership, and release. |
| [Package README: TUI](../packages/tui/README.md) | npm visitor | Terminal package install, quick start, and document links. |
| [Package README: GUI](../packages/gui/README.md) | npm visitor | Desktop and Web package install, quick start, and document links. |
| [Pre-split changelog](history/CHANGELOG-pre-split.md) | Everyone | History of `opencode-next-prompt` through 0.4.1. |

## Release history

- [Changelog index](../CHANGELOG.md)
- [`opencode-next-prompt-tui`](../packages/tui/CHANGELOG.md)
- [`opencode-next-prompt-gui`](../packages/gui/CHANGELOG.md)
