# Terminal host protocol

This document owns the OpenCode terminal host surface for `opencode-next-prompt-tui`: context members, events, slots and keymap, placeholder contract, and session calls. The shared prediction protocol is in [Prediction protocol](../../../docs/PROTOCOL.md); user behavior is in [User guide](../../../docs/SPEC.md).

## Context

| Context member | Used for |
| --- | --- |
| `options` | Untrusted plugin options, normalized by `normalizeOptions`. |
| `data.session` | Session status, messages, `parentID`, family, permissions, forms, pending messages, and location. |
| `data.on` | Session and TUI events. |
| `client.session` | Source-session generation. |
| `renderer` | Focused editor, `focused_editor` and `frame` events, and render requests. |
| `keymap` | Current mode and layer registration. |
| `ui` | Router, tabs, slots, and toasts. |
| `location` | Fallback workspace location when a session has none. |

## Terminal events

The plugin subscribes to these events and filters them to the current session (the routed session, or the active tab when tabs are enabled):

| Event | Payload used | Action |
| --- | --- | --- |
| `session.status` | `sessionID`, `status.type` | `busy` invalidates; `idle` requests a prediction. |
| `session.execution.started` | `sessionID` | Invalidates the ready suggestion and aborts the active request. |
| `session.execution.succeeded` | `sessionID` | Requests a prediction. |
| `session.execution.interrupted` | `sessionID` | Requests a prediction. |
| `session.execution.failed` | `sessionID` | Requests a prediction. |
| `session.compaction.started` | `sessionID` | Invalidates. |
| `session.compaction.ended` | `sessionID` | Requests a prediction. |
| `session.revert.staged` | `sessionID` | Invalidates. |
| `session.revert.committed` | `sessionID` | Invalidates. |
| `session.revert.cleared` | `sessionID` | Requests a prediction. |
| `session.idle` | `sessionID` | Requests a prediction when the status event is missing. |
| `session.deleted` | `sessionID` | Invalidates when it is the current or last active session. |
| `tui.session.select` | none | Updates the active session and invalidates. |

`syncActiveSession` runs on the current-session path before the action. A route change without an event is detected on the next prediction attempt, which updates the active session and invalidates.

## Slots and keymap

The plugin claims two slots:

| Slot | Claim | Purpose |
| --- | --- | --- |
| `app` | `append: "app"`, render returns `null` | Registers the keymap layer from a live Solid owner inside the component tree. The app slot is always mounted and has one instance per TUI session. |
| `prompt.footer` | `append: "prompt.footer"`, render stores the input | Reads `sessionID` and `mode` at decision time. `mode === "shell"` means shell mode. The input also carries `showDetails`, which the plugin does not use. |

The keymap layer has `priority: 1000` and one command:

| Field | Value |
| --- | --- |
| `id` | `opencode-next-prompt.accept` |
| `title` | `Accept next-prompt suggestion` |
| `group` | `next-prompt` |
| `bind` | `options.acceptKey` (default `right`) |
| `enabled` | A `ready` suggestion for the current session, keymap mode `base`, no decision-point blocker, not shell mode, and a focused empty prompt. |
| `run` | Inserts the text, schedules an intrinsic-size invalidation, moves to the end of the buffer, requests a render, and returns `undefined`; returns `false` when no suggestion is acceptable. |

The placeholder contract is a writable `placeholder: string | null` on the focused editor. The plugin writes ` [<key>] <text>` and saves the host's previous value. The editor is recognized by structure:

| Member | Requirement |
| --- | --- |
| `plainText` | A string. |
| `placeholder` | A string or `null`. |
| `isDestroyed` | Falsy for a writable editor. |
| `insertText(text)` | Function. |
| `gotoBufferEnd(options?)` | Function. |
| `invalidateIntrinsicSize()` | Function. |
| `maxLength` | Must be absent; a single-line `InputRenderable` carries it and is rejected. |

`instanceof` is not usable across the plugin/host boundary because the opencode binary bundles its own copy of `@opentui/core`; the structural check is the contract.

## Terminal session calls

| Call | Request | Response and timing |
| --- | --- | --- |
| `client.session.generate` | `{ sessionID, prompt }` | `{ text, tokens, cost }`; receives the prediction `AbortSignal`. |

Only an idle root session is sampled: `decisionPoint` returns `child session` when `data.session.get(sessionID).parentID` is set, so a child/subagent session gets no request or suggestion. The request is raced against `options.timeoutMs`; the timeout aborts the controller and returns `{ ok: false }`. A run counter increments on every prediction and on `dispose`; a result from an older run is dropped. `session.generate` writes no messages to the main session and emits no execution events. It uses the session's complete history, instructions, tools, model, agent, and variant, so the request shares the next turn's cacheable prefix and performs one model call without executing tools. The response `text` goes through the shared strict JSON parser (64 KiB response cap and 240-character suggestion limit; see [Prediction protocol](../../../docs/PROTOCOL.md#output-parsing)). The transport logs `tokens`, `cost`, and cache read/write counts to the debug log without message or tool text.

## Implementation

Terminal setup and events: [`packages/tui/src/index.ts`](../src/index.ts#L20). Terminal transport: [`packages/tui/src/predict.ts`](../src/predict.ts#L37).
