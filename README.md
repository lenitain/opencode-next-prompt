# opencode-next-prompt

Predicts your next message after the assistant replies and shows it at the prompt — accept it with a keypress. Available in the terminal UI and in OpenCode Desktop.

The plugin targets the latest OpenCode only: **2.5.1 or later** for the terminal, and the Rune desktop with the Psychoscript GUI contract **1.21 or later** for the desktop half. Older releases, including the Electron desktop, are not supported.

## Install

```sh
opencode plugin add opencode-next-prompt
```

Or add the package to `~/.config/opencode/opencode.json(c)` by hand:

```json
{
  "plugins": ["opencode-next-prompt"]
}
```

Restart OpenCode afterwards. One entry in `opencode.json(c)` loads the TUI part in the terminal and the GUI part in the desktop app. To use the terminal plugin only — including when connected to a remote server — list it in `cli.json` instead.

## Usage

In the terminal, after each reply, a suggested next message appears in gray at the input, prefixed with the accept key (**→** by default).

- Press the accept key while the input is empty to fill it in. With text in the input, or while a dialog, queued message, or shell prompt is active, the key keeps its normal behavior.
- The suggestion belongs to the turn: typing, opening a dialog, or switching to the shell prompt only hides it. It is dropped when a new turn starts, the conversation is reverted or compacted, or the session changes.
- Accepting fills the input without consuming the suggestion — delete the accepted text and it comes back.
- With [`autoSubmit`](#configuration) enabled, a ready suggestion is filled in and submitted like pressing Enter after `autoSubmitDelayMs` without keyboard activity. Any keypress or paste cancels it for that suggestion, and it never runs while the prompt is not focused, is non-empty, is in shell mode, or a dialog/queued message is present. `autoSubmit` is terminal-only.
- Nothing is predicted while a permission/form dialog is open or a message is queued: the next action is already decided.
- A prediction is one short line (at most 170 characters). The editor may visually truncate it, but the full text is inserted.

### Desktop

After each reply, the suggestion appears as inline ghost text in the composer, prefixed with the accept key: `→ 跑一下测试确认修复`.

- Press the accept key while the composer is focused and empty. The command is published as `opencode-next-prompt.accept` and listed in **Settings > Shortcuts** for rebinding.
- The ghost text hides while the composer has text, the session is busy, waiting for a permission or question, or another session is routed. Accepting fills the composer; clear the composer to show the suggestion again.
- The desktop half uses the same prediction prompt, turn key, eligibility rules, and model chain as the terminal half.
- `autoSubmit` is not supported in the desktop app yet; enabling it shows a warning toast.

## Configuration

```json
{
  "plugins": [
    {
      "package": "opencode-next-prompt",
      "options": {
        "acceptKey": "right",
        "timeoutMs": 20000,
        "model": "my-provider/fast-model",
        "variant": "low",
        "includeToolContext": false,
        "autoSubmit": false,
        "autoSubmitDelayMs": 30000
      }
    }
  ]
}
```

| Option               | Default       | Description                                                                                                                                                |
| -------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `acceptKey`          | `right`       | Key that accepts the suggestion (only effective while the input is empty). In the desktop app it is a keybind name such as `right` or `tab`.                |
| `timeoutMs`          | `20000`       | Timeout per prediction, 1000–300000 ms. A timed-out prediction is dropped; there is no retry.                                                              |
| `model`              | session model | Model used for predictions, as `provider/model` (or `provider/model#variant`). See [Prediction model](#prediction-model).                                  |
| `variant`            | auto          | Reasoning effort for predictions. By default the model's lowest variant is used. Set it explicitly (e.g. `"high"`) or use `"default"` to disable variants. |
| `includeToolContext` | `false`       | Also send the last completed tool's input and output to the prediction model.                                                                              |
| `autoSubmit`         | `false`       | Automatically fill in and submit a ready suggestion after the inactivity delay. Any keypress or paste cancels it for that suggestion. Terminal only.        |
| `autoSubmitDelayMs`  | `30000`       | Inactivity delay before `autoSubmit`, 1000–600000 ms. Only used when `autoSubmit` is enabled.                                                              |

Invalid values fall back to the default and are reported with a warning toast.

### Prediction model

Every suggestion is a separate model call, so it is worth pointing it at a fast model. The prediction model is resolved in this order:

1. the `model` option
2. `agents["next-prompt"].model` in `opencode.json(c)`
3. `agents.title.model`
4. the current session's model

```jsonc
{
  "agents": {
    "title": {
      "model": "my-provider/fast-model",
    },
    "next-prompt": {
      "model": "my-provider/fast-model",
      "hidden": true,
    },
  },
}
```

Free OpenCode Zen models (`opencode/*-free`) cannot be used — see [Limitations](#limitations).

### Rebinding the accept key

The accept action is registered as the command `opencode-next-prompt.accept`. In the terminal, rebind it in `cli.json` under `keybinds`; the plugin's `acceptKey` option sets its default. In the desktop app, change it in **Settings > Shortcuts**, or set `acceptKey` as the default.

## Limitations

- **Free OpenCode Zen models (`opencode/*-free`) cannot power predictions.** The Zen free-tier gateway rejects the plugin's tool-free prediction request with a misleading `Free usage limit reached` error, so the turn simply shows no suggestion — the main conversation on the same model is unaffected. This is an upstream bug ([anomalyco/opencode#49723](https://github.com/anomalyco/opencode/issues/49723)); configure a non-free prediction model.
- Suggestions are only produced for the focused session; switching to another session starts a fresh prediction on its next turn.
- Only the latest OpenCode is supported: the terminal half needs 2.5.1+, and the desktop half needs the Rune desktop with the Psychoscript GUI contract 1.21+.
- The desktop GUI half is adopted from the app's local server. When the desktop app connects to a remote server, that server's package GUI part is not loaded; the terminal half is unaffected.
- The browser (web) build of OpenCode Desktop runs its built-in GUI plugins only; a package listed in `opencode.json(c)` does not load its GUI half there. The terminal half is unaffected.

## Privacy

Each suggestion is one extra model call that sends the recent conversation to the prediction model, which may be a different provider than the session's. With `includeToolContext` enabled, the last tool's input and output are sent too. Use a local or trusted provider for sensitive projects.

## Debugging

```sh
NEXT_PROMPT_DEBUG=1 opencode
```

In the terminal, logs are written to `$TMPDIR/opencode-next-prompt.log` (1 MB, rotated to `.log.1`); set `NEXT_PROMPT_DEBUG_FILE` to use another path. The desktop half writes to the window console instead. Logs contain session and model metadata and lengths, never transcript text.

## Development

See [CONTRIBUTING.md](https://github.com/lenitain/opencode-next-prompt/blob/main/CONTRIBUTING.md).

## License

MIT
