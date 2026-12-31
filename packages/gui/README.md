# opencode-next-prompt-gui

The Desktop and Web half of opencode-next-prompt: predicts the message you would send next after an OpenCode assistant reply and renders it as inline ghost text in the composer.

Requires OpenCode 2.6.6 or later. The manifest targets Psychoscript GUI contract 1.22 and supports the Linux, macOS, Windows, and Web hosts.

## Install

```sh
opencode plugin add opencode-next-prompt-gui
```

OpenCode adds the package to global `opencode.json(c)`. OpenCode Desktop and Web load the GUI half from the connected server, including a remote server, after you approve the `server-write` capability in the trust prompt. Restart OpenCode, or use the desktop **Reload** action, if the plugin does not load.

`opencode-next-prompt` 0.4.1 and earlier shipped both halves in one package. Remove that entry before installing this package; the [install guide](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/INSTALL.md#upgrade-from-the-single-package) covers the migration. Install `opencode-next-prompt-tui` as well when you use the terminal.

## Quick start

After a reply, the composer shows `[→] suggestion`. Press the accept key while the composer is focused and empty to fill it in. Suggestions are never sent automatically.

A minimal `opencode.json(c)` entry:

```json
{
  "plugins": [
    {
      "package": "opencode-next-prompt-gui",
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
- [GUI host protocol](https://github.com/lenitain/opencode-next-prompt/blob/main/packages/gui/docs/protocol.md)
- [Changelog](https://github.com/lenitain/opencode-next-prompt/blob/main/packages/gui/CHANGELOG.md)
- [Documentation index](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/README.md)

## License

MIT
