# User guide

This guide owns what a user sees and can do. Internal state and host fields are outside its scope; see [Design](DESIGN.md), the shared [Prediction protocol](PROTOCOL.md), and the [Terminal host protocol](../packages/tui/docs/protocol.md) / [GUI host protocol](../packages/gui/docs/protocol.md).

**A suggestion** is one predicted next user message. **A turn** is the latest user message and the assistant reply after it; the plugin keys every suggestion to that pair. **A prediction** is the single model call that produces a suggestion.

## When a suggestion appears

The terminal requests a prediction when the focused session becomes idle after a turn ends — success, failure, interruption, or compaction — and when a cancelled revert returns the session to idle. It does not request one while the session is not idle, a permission or form dialog is waiting, or a message is queued; those states mean the next action is already decided. It also skips a session with no user message or no assistant reply after the latest user message.

The GUI half (Desktop and Web) requests a prediction when the routed session is idle and its status or message version changes. It has no separate permission, form, or queue check; any non-idle session status, including waiting for permission, blocks the request and discards a ready suggestion.

A suggestion is one short line, at most 170 characters. If the model answers `NO_SUGGESTION`, or the call fails or times out, the turn has no suggestion. There is no retry within a turn; the next turn starts a new prediction.

Only the focused session is predicted. In the terminal that is the routed session, or the active tab when tabs are enabled; in the GUI half it is the routed session. The terminal event table is in the [Terminal host protocol](../packages/tui/docs/protocol.md#terminal-events); the GUI event table is in the [GUI host protocol](../packages/gui/docs/protocol.md#gui-server-events).

## At the terminal prompt

The suggestion appears in gray inside the prompt placeholder, prefixed with the accept key in brackets: ` [→] run the tests to confirm the fix`. The leading space and brackets belong to the plugin. The host's own placeholder is restored when the suggestion is discarded or the plugin unloads.

Press the accept key while the prompt is empty, focused, in normal keymap mode, not in shell mode, and no dialog or queued message is active. The plugin inserts the text and moves the cursor to the end. With any text in the prompt, the key keeps its normal cursor behavior.

Accepting does not consume the suggestion: delete the inserted text and the same suggestion appears again. Typing, opening a dialog, or switching to the shell prompt only hides it; clearing the input, closing the dialog, or leaving shell mode shows it again.

The suggestion is discarded when a new execution starts, the session becomes busy, a revert is staged or committed, compaction starts, the session is deleted, or the session changes. A `session.idle` event or a completed execution after that starts a fresh prediction.

The accept action is the command `opencode-next-prompt.accept`. Its default binding is `acceptKey`; rebind it in `cli.json` under `keybinds`, or change `acceptKey` to change the default. Rendering and the accept command are in [Design](DESIGN.md#terminal-rendering-and-input).

## Auto-submit

`autoSubmit` is off by default. When enabled, a ready suggestion in the terminal is inserted and submitted like pressing Enter after `autoSubmitDelayMs` without keyboard activity.

Any keypress or paste cancels the pending submit for that suggestion; the suggestion remains ready and can still be accepted manually. The timer is armed when the suggestion becomes ready. When it fires, the plugin submits only if the suggestion still belongs to the current turn and session, the prompt is focused and empty, the prompt is not in shell mode, and no dialog or queued message is active. If a check fails, nothing is submitted and the timer is not re-armed.

`autoSubmit` is terminal-only. The GUI half shows `autoSubmit is only available in the terminal UI.` and ignores the option. The timer and guard sequence are in [Design](DESIGN.md#terminal-rendering-and-input).

## At the Desktop and Web composer

The suggestion appears as inline ghost text in the composer, prefixed with the accept key: `→ run the tests to confirm the fix`. Press the accept key while the composer is focused and empty. The command is published as `opencode-next-prompt.accept` and listed in **Settings > Shortcuts** for rebinding.

The ghost text is hidden while the composer has text, the routed session is not idle, the composer is not active, or another session is routed. Accepting fills the composer and focuses it; clearing the composer shows the suggestion again while it is still current.

The GUI suggestion is discarded when the routed session leaves idle — including waiting for permission — when the route changes, when an execution or compaction starts, when a revert is staged or committed, or when the session is deleted. Returning to idle starts a fresh prediction. The GUI half uses the same prediction prompt, turn key, options, and model chain as the terminal half. GUI wiring is in [Design](DESIGN.md#desktop-rendering-and-input).

## Configuration

Plugin options live under the package entry: `opencode-next-prompt-tui` in `cli.json` or `opencode-next-prompt-gui` in `opencode.json(c)`. Each package entry has its own options; use the matching package name in the object below.

```json
{
  "plugins": [
    {
      "package": "opencode-next-prompt-gui",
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

| Option | Default | Effect |
| --- | --- | --- |
| `acceptKey` | `right` | Key that accepts the suggestion while the input is empty; the GUI half also lists it in Settings > Shortcuts. |
| `showAcceptKey` | `true` | Prefix the suggestion with the accept key, as in `[→] suggestion`. `false` shows the suggestion text alone. |
| `timeoutMs` | `20000` | Deadline for one prediction, in milliseconds. A timed-out prediction leaves the turn without a suggestion. |
| `model` | session model | Model used for predictions, as `provider/model`, `provider/model#variant`, or a bare model id. Without a configured or session model, the request omits the model and the host default applies. |
| `variant` | auto | Reasoning effort. The default picks the model's lowest variant; `default` disables variants. |
| `includeToolContext` | `false` | Send the last completed tool's input and output with the transcript. |
| `autoSubmit` | `false` | Insert and submit a ready terminal suggestion after the inactivity delay. |
| `autoSubmitDelayMs` | `30000` | Inactivity delay before `autoSubmit`, in milliseconds. |

Invalid option types and ranges fall back to the default and produce a warning toast. A model or variant that fails validation during a prediction produces an error toast instead. The full accepted types and ranges are in [Protocol](PROTOCOL.md#options); install examples are in [Install and operate](INSTALL.md#configure).

### Prediction model

Every suggestion is a separate model call, so point it at a fast model. The prediction model is resolved in this order:

1. the `model` option
2. `agents["next-prompt"].model` in `opencode.json(c)` (`next_prompt` is accepted as an alias)
3. `agents.title.model`
4. the current session model

`model` accepts `provider/model`, `provider/model#variant`, or a bare model id. A bare id uses the session provider, then the provider of a configured `next-prompt` or `title` agent, then the only provider that carries the model. An unknown provider or model, or a variant the model advertises but does not include, is a configuration error: the plugin shows an error toast and does not call the model. A model with no variant list accepts the requested variant. When no model is configured and the session has none, the request omits the model and the host default applies.

`variant` sets reasoning effort. By default the lowest variant the model advertises is used, ordered `none`, `minimal`, `min`, `low`, `medium`, `high`, `xhigh`, `max`; `"default"` disables variants. A configured variant is validated against the model when the model advertises a variant list; a model with no list accepts the requested name.

An invalid `agents.title.model` falls back to the session model with a warning. An invalid `model` option or `next-prompt` model is an error rather than a fallback, so a typo never runs a silently different model. The terminal half reads the location-scoped catalog in `Context.data`; the GUI half reads `/api/model`, `/api/agent`, and the routed session. Resolution and validation are in [Design](DESIGN.md#model-resolution).

Free OpenCode Zen models (`opencode/*-free`) cannot power predictions; see [Limits](#limits).

### Rebinding the accept key

The accept action is registered as `opencode-next-prompt.accept`. In the terminal, rebind it in `cli.json` under `keybinds`; the plugin's `acceptKey` option sets its default. In the GUI half, change it in **Settings > Shortcuts**, or set `acceptKey` as the default.

```json
{
  "keybinds": {
    "opencode-next-prompt.accept": "tab"
  }
}
```

## Privacy

Each suggestion is one extra model call that sends the recent conversation to the prediction model, which may be a different provider than the session's. With `includeToolContext` enabled, the last completed tool's input and output are sent too. Use a local or trusted provider for sensitive projects.

The plugin writes diagnostics for session and model identifiers, lengths, and errors; it does not write transcript text to the debug log.

## Limits

- **Free OpenCode Zen models (`opencode/*-free`) cannot power predictions.** The Zen free-tier gateway rejects the plugin's tool-free prediction request with a misleading `Free usage limit reached` error, so the turn has no suggestion; the main conversation on the same model is unaffected. This is an upstream bug ([anomalyco/opencode#49723](https://github.com/anomalyco/opencode/issues/49723)); configure a non-free prediction model.
- Suggestions are only produced for the focused session; switching sessions starts a fresh prediction on the next turn.
- Both packages require OpenCode 2.6.6 or later. The GUI half requires the Rune desktop with the Psychoscript GUI contract 1.22 or later. Older releases, including the Electron desktop, are not supported.
- The GUI half loads in OpenCode Desktop, OpenCode Web, and Desktop connected to a remote server. Configure `opencode-next-prompt-gui` in the connected server's global or active local project `opencode.json(c)` and approve its trust prompt there.
- `autoSubmit` is terminal-only; the GUI composer API exposes no submit action.
- A failed or timed-out prediction is not retried; the next turn is the next attempt.

## Next

Installation, desktop loading, upgrades, and diagnostics are in [Install and operate](INSTALL.md). The state machine, context construction, and failure mapping are in [Design](DESIGN.md). The shared prompt, parser, and option schema are in [Prediction protocol](PROTOCOL.md); host interfaces are in the [Terminal host protocol](../packages/tui/docs/protocol.md) and [GUI host protocol](../packages/gui/docs/protocol.md).
