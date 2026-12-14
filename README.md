# opencode-next-prompt

Predicts the message you would send next after an OpenCode assistant reply and offers it at the prompt; one keypress accepts it.

Most replies end with a question, proposal, or result that makes the next message obvious. The plugin turns that implied message into an editable draft instead of making you type it out.

The terminal half writes the suggestion into the prompt placeholder. The desktop half renders it as inline ghost text in the composer. Both halves use the same prediction prompt, turn key, suggestion store, options, and model chain.

## Status

`0.3.2` is the latest published release and contains the terminal half. The desktop half in this checkout is unreleased and ships in the next version.

The current checkout requires OpenCode 2.5.1 or later for the terminal half, and the Rune desktop with the Psychoscript GUI contract 1.21 or later for the desktop half. The published 0.3.2 terminal build supports OpenCode 2.1.4 or later. Older releases and the Electron desktop are not supported.

## Install

```sh
opencode plugin add opencode-next-prompt
```

Restart OpenCode if the plugin does not load. One entry in `opencode.json(c)` loads the terminal half and, where supported, the desktop half; a `cli.json` entry loads the terminal half alone, including when the terminal connects to a remote server. The complete procedure, including the desktop plugin trust step, is in [Install and operate](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/INSTALL.md).

## Use

After a reply, the terminal prompt shows `[→] suggestion`; the desktop composer shows `→ suggestion`. Press the accept key while the input is empty to fill it in. Accepting does not consume the suggestion: delete the inserted text and it comes back. At the terminal, typing, moving focus to a dialog, or entering shell mode only hides it until the input is available again. In the desktop composer, typing hides it; clearing the composer shows it again.

`autoSubmit` can send a ready terminal suggestion after a period without keyboard activity; it is off by default and is not supported in the desktop half. See the [user guide](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/SPEC.md).

## Privacy

Each suggestion is one extra model call that sends the recent conversation to the prediction model, which may be a different provider than the session's. With `includeToolContext` enabled, the last completed tool's input and output are sent too. Use a local or trusted provider for sensitive projects.

## Documentation

- [User guide](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/SPEC.md): what appears, when it appears, how to accept it, and how options change behavior.
- [Install and operate](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/INSTALL.md): install, desktop loading, configuration, verification, upgrade, uninstall, and troubleshooting.
- [Design](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/DESIGN.md): terms, state machine, context construction, model resolution, rendering, and failure mapping.
- [Protocol](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/PROTOCOL.md): host events, slots, HTTP calls, manifest fields, prompt format, and the option schema.
- [Changelog](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/CHANGELOG.md): released versions and the unreleased desktop work.
- [Contributing](https://github.com/lenitain/opencode-next-prompt/blob/main/docs/CONTRIBUTING.md): setup, commands, generated files, host coupling, and release.

## License

MIT
