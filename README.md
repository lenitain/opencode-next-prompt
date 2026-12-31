# opencode-next-prompt

Predicts the message you would send next after an OpenCode assistant reply and offers it at the prompt; one keypress accepts it.

The repository publishes two OpenCode plugins from one shared codebase:

| Package | Clients | Entry | Changelog |
| --- | --- | --- | --- |
| [`opencode-next-prompt-tui`](packages/tui/README.md) | OpenCode terminal (TUI) | `./tui` | [changelog](packages/tui/CHANGELOG.md) |
| [`opencode-next-prompt-gui`](packages/gui/README.md) | OpenCode Desktop (Rune) and Web | `./gui-experimental` | [changelog](packages/gui/CHANGELOG.md) |

## Status

`opencode-next-prompt-tui` `0.2.0` and `opencode-next-prompt-gui` `0.2.1` are the current releases of the split packages. Both require OpenCode 2.6.6 or later. The GUI package targets the Rune desktop with Psychoscript GUI contract 1.22 and loads in Desktop and Web, including against remote servers. Older releases and the Electron desktop are not supported. `opencode-next-prompt` 0.4.1 and earlier is the predecessor package; its history is in [the pre-split changelog](docs/history/CHANGELOG-pre-split.md).

## Install

Terminal:

```sh
opencode plugin add opencode-next-prompt-tui
```

Desktop or Web:

```sh
opencode plugin add opencode-next-prompt-gui
```

The TUI package is added to `cli.json`; the GUI package is added to global `opencode.json(c)`. Install both packages when you use both clients. Requirements, migration, configuration, verification, and troubleshooting are in [Install and operate](docs/INSTALL.md).

## Documentation

Start with the [documentation index](docs/README.md).

- [User guide](docs/SPEC.md): behavior, options, privacy, and limits.
- [Install and operate](docs/INSTALL.md): installation, migration, upgrades, uninstallation, and troubleshooting.
- [Design](docs/DESIGN.md): shared core, state machine, adapters, and failure mapping.
- [Prediction protocol](docs/PROTOCOL.md): shared prompt, parser, options, and version rules.
- [Terminal host protocol](packages/tui/docs/protocol.md) and [GUI host protocol](packages/gui/docs/protocol.md).
- [Contributing](docs/CONTRIBUTING.md): workspace layout, build, tests, documentation ownership, and release.
- [Changelog index](CHANGELOG.md): per-package changelogs and [pre-split history](docs/history/CHANGELOG-pre-split.md).

## License

MIT
