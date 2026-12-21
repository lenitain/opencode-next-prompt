# Terminal host protocol

This document owns the OpenCode terminal host surface for `opencode-next-prompt-tui`: context members, events, slots and keymap, placeholder contract, and session calls. The shared prediction protocol is in [Prediction protocol](../../../docs/PROTOCOL.md); user behavior is in [User guide](../../../docs/SPEC.md).

## Context

| Context member | Used for |
| --- | --- |
| `options` | Untrusted plugin options, normalized by `normalizeOptions`. |
| `data.session` | Session status, messages, family, permissions, forms, pending messages, and location. |
| `data.location` | Agent, model, and provider lists. |
| `data.on` | Session and TUI events. |
| `client.session` | Helper creation, generation, and removal. |
| `renderer` | Focused editor, `focused_editor` and `frame` events, render requests, and key input. |
| `keymap` | Current mode, layer registration, and command dispatch. |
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
| `tui.session.select` | none | Updates the active session, resets model notices, and invalidates. |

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

`autoSubmit` dispatches the host command `prompt.submit` after inserting a ready suggestion, which is the same path the `tui.command.execute` event uses.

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
| `client.session.create` | `{ parentID, title: "next-prompt-suggestion", agent?, model?, permissions: [{ action: "*", resource: "*", effect: "deny" }] }` | `{ id }`; receives the prediction `AbortSignal`. |
| `client.session.generate` | `{ sessionID: helperID, prompt }` | `{ text }`; receives the same signal. |
| `client.session.remove` | `{ sessionID: helperID }` | No value; 5-second timeout; failures are logged. |

The request is raced against `options.timeoutMs`; the timeout aborts the controller and returns `{ ok: false }`. A run counter increments on every prediction and on `dispose`; a result from an older run is dropped. The helper is removed in `finally`, including after a late create or an aborted generate. `session.generate` writes no messages to the main session and emits no execution events.

## Implementation

Terminal setup and events: [`packages/tui/src/index.ts`](../src/index.ts#L22). Terminal transport: [`packages/tui/src/predict.ts`](../src/predict.ts#L46).
