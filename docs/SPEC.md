# User guide

This guide owns what a user sees and can do. Internal state and host fields are outside its scope; see [Design](DESIGN.md), the shared [Prediction protocol](PROTOCOL.md), and the [Terminal host protocol](../packages/tui/docs/protocol.md) / [GUI host protocol](../packages/gui/docs/protocol.md).

**A suggestion** is one predicted next user message. **A turn** is the latest user message and the assistant reply after it; the plugin keys every suggestion to that pair. **A prediction** is the single model call that produces a suggestion.

## When a suggestion appears

The terminal requests a prediction when the focused session becomes idle after a turn ends — success, failure, interruption, or compaction — and when a cancelled revert returns the session to idle. It does not request one while the session is not idle, a permission or form dialog is waiting, or a message is queued; those states mean the next action is already decided. It also skips a child session (a subagent thread) and a session with no user message or no assistant reply after the latest user message.

The GUI half (Desktop and Web) requests a prediction when the routed session is idle and its status or message version changes. It has no separate permission, form, or queue check; any non-idle session status, including waiting for permission, blocks the request and discards a ready suggestion. It also skips child sessions.

A suggestion is one short line, at most 240 characters. The model must return a single JSON object `{"suggestion": string | null}` with no extra keys; a `null` suggestion, malformed or oversized output, a call failure, or a timeout leaves the turn without a suggestion. There is no retry within a turn; the next turn starts a new prediction.

Only a focused root session is predicted. In the terminal that is the routed session, or the active tab when tabs are enabled; in the GUI half it is the routed session. The terminal event table is in the [Terminal host protocol](../packages/tui/docs/protocol.md#terminal-events); the GUI event table is in the [GUI host protocol](../packages/gui/docs/protocol.md#gui-server-events).

## Prediction request

A prediction calls `session.generate` on the focused root session with one app-generated user message. The request uses the session's complete history, instructions, tools, agent, model, and variant, so its prefix matches the session's next turn and the provider can reuse its prompt cache. The plugin creates no child session; `session.generate` writes no messages, emits no execution events, and performs one model call without executing tools. Each prediction's tokens and cost are added to the source session's totals. The raw response is capped at 64 KiB and must pass the strict JSON suggestion contract in [Protocol](PROTOCOL.md#output-parsing).

## At the terminal prompt

The suggestion appears in gray inside the prompt placeholder, prefixed with the accept key in brackets: ` [→] run the tests to confirm the fix`. The leading space and brackets belong to the plugin. The host's own placeholder is restored when the suggestion is discarded or the plugin unloads.

Press the accept key while the prompt is empty, focused, in normal keymap mode, not in shell mode, and no dialog or queued message is active. The plugin inserts the text and moves the cursor to the end. With any text in the prompt, the key keeps its normal cursor behavior.

Accepting does not consume the suggestion: delete the inserted text and the same suggestion appears again. Typing, opening a dialog, or switching to the shell prompt only hides it; clearing the input, closing the dialog, or leaving shell mode shows it again.

The suggestion is discarded when a new execution starts, the session becomes busy, a revert is staged or committed, compaction starts, the session is deleted, or the session changes. A `session.idle` event or a completed execution after that starts a fresh prediction.

The accept action is the command `opencode-next-prompt.accept`. Its default binding is `acceptKey`; rebind it in `cli.json` under `keybinds`, or change `acceptKey` to change the default. Rendering and the accept command are in [Design](DESIGN.md#terminal-rendering-and-input).

## At the Desktop and Web composer

The suggestion appears as inline ghost text in the composer, prefixed with the accept key in brackets: `[→] run the tests to confirm the fix`. Press the accept key while the composer is focused and empty. The command is published as `opencode-next-prompt.accept` and listed in **Settings > Shortcuts** for rebinding.

The ghost text is hidden while the composer has text, the routed session is not idle, the composer is not active, or another session is routed. Accepting fills the composer and focuses it; clearing the composer shows the suggestion again while it is still current.

The GUI suggestion is discarded when the routed session leaves idle — including waiting for permission — when the route changes, when an execution or compaction starts, when a revert is staged or committed, or when the session is deleted. Returning to idle starts a fresh prediction. The GUI half uses the same prediction request, prompt, turn key, and options as the terminal half. GUI wiring is in [Design](DESIGN.md#desktop-rendering-and-input).

## Configuration

Plugin options live under the package entry: `opencode-next-prompt-tui` in `cli.json` or `opencode-next-prompt-gui` in `opencode.json(c)`. Each package entry has its own options; use the matching package name in the object below.

```json
{
  "plugins": [
    {
      "package": "opencode-next-prompt-gui",
      "options": {
        "acceptKey": "right",
        "showAcceptKey": true,
        "timeoutMs": 20000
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

Invalid option types and ranges fall back to the default and produce a warning toast. The full accepted types and ranges are in [Protocol](PROTOCOL.md#options); install examples are in [Install and operate](INSTALL.md#configure).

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

Each suggestion is one extra model call through `session.generate` on the source session. The call sends the session's complete history, including tool output and file contents, to the session's own model and provider; that provider may still be remote. Use a local or trusted provider for sensitive projects.

Each prediction's tokens and cost are added to the source session's totals.

The plugin writes diagnostics for session identifiers, lengths, errors, and prediction usage (input, output, cache read/write token counts, and cost); it does not write message or tool text to the debug log.

## Limits

- Suggestions are only produced for the focused root session; child/subagent sessions are skipped, and switching sessions starts a fresh prediction on the next turn.
- Both packages require OpenCode 2.6.6 or later. The GUI half requires the Rune desktop with the Psychoscript GUI contract 1.22 or later. Older releases, including the Electron desktop, are not supported.
- The GUI half loads in OpenCode Desktop, OpenCode Web, and Desktop connected to a remote server. Configure `opencode-next-prompt-gui` in the connected server's global or active local project `opencode.json(c)` and approve its trust prompt there.
- A failed, timed-out, malformed, or oversized prediction is not retried; the next turn is the next attempt.
- A prediction sent just before a new user message can still finish and count tokens toward the source session even though its suggestion is discarded when the turn changes.

## Next

Installation, desktop loading, upgrades, and diagnostics are in [Install and operate](INSTALL.md). The state machine, prediction request, and failure mapping are in [Design](DESIGN.md). The shared prompt, parser, and option schema are in [Prediction protocol](PROTOCOL.md); host interfaces are in the [Terminal host protocol](../packages/tui/docs/protocol.md) and [GUI host protocol](../packages/gui/docs/protocol.md).
