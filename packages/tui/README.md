# opencode-next-prompt-tui

The terminal (TUI) half of opencode-next-prompt: predicts the message you would send next after an OpenCode assistant reply and renders it in the prompt placeholder.

Requires OpenCode 2.6.6 or later.

## Install

```sh
opencode plugin add opencode-next-prompt-tui
```

OpenCode adds the package to `~/.config/opencode/cli.json`. The terminal half stays active when the CLI connects to a remote server. Restart OpenCode if the plugin does not load.

`opencode-next-prompt` 0.4.1 and earlier shipped both halves in one package. Remove that entry before installing this package; the [install guide](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/INSTALL.md#upgrade-from-the-single-package) covers the migration. Install `opencode-next-prompt-gui` as well when you use Desktop or Web.

## Quick start

After a reply, the prompt shows `[→] suggestion`. Press the accept key while the prompt is empty and focused to fill it in. Suggestions are never sent automatically.

A minimal `cli.json` entry:

```json
{
  "plugins": [
    {
      "package": "opencode-next-prompt-tui",
      "options": {
        "acceptKey": "right",
        "timeoutMs": 20000
      }
    }
  ]
}
```

Predictions send the session's complete history to the session's own model and provider. Use a local or trusted provider for sensitive projects.

## Documentation

- [User guide](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/SPEC.md)
- [Install and operate](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/INSTALL.md)
- [Terminal host protocol](https://github.com/lenitain/opencode-next-prompt/blob/main/packages/tui/docs/protocol.md)
- [Changelog](https://github.com/lenitain/opencode-next-prompt/blob/main/packages/tui/CHANGELOG.md)
- [Documentation index](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/README.md)

## License

MIT
