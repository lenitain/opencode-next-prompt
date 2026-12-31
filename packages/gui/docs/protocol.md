# GUI host protocol (Desktop and Web)

This document owns the Psychoscript GUI host surface for `opencode-next-prompt-gui`: manifest, services, accept command, HTTP calls, and server events. It runs in both OpenCode Desktop and OpenCode Web. The shared prediction protocol is in [Prediction protocol](../../../docs/PROTOCOL.md); user behavior is in [User guide](../../../docs/SPEC.md).

## Manifest

| Key | Value in this checkout |
| --- | --- |
| `id` | `opencode-next-prompt` |
| `name` | `Next Prompt` |
| `version` | Injected from `packages/gui/package.json` (currently `0.2.1`). |
| `description` | `Predicts your next message and offers it at the composer.` |
| `contract` | `1.22` |
| `entry` | `index.js` |
| `os` | `linux`, `macos`, `windows`, `web` |
| `capabilities` | `server-write` |
| `license` | `MIT` |

The manifest source is `packages/gui/src/plugin.toml`; `tools/build-gui.ts` copies it to `packages/gui/gui/plugin.toml` with the package version, copies `packages/gui/src/locales/`, and bundles the window half and shared core into `packages/gui/gui/index.js` as CommonJS. The app requires `@opencode/plugin` with its own `require`; the bundle has no other runtime import.

## GUI services

| Service | Members used |
| --- | --- |
| `Sessions` | `Routed()`, `Changed`, `RoutedChanged`. |
| `Server` | `RequestAsync(method, path, body?, options?)`, `EncodeUri(value)`, `OnEvent(prefix, filter)`. |
| `Composer` | `Active()`, `Text()`, `InsertText(text)`, `Focus()`, `Focused()`, `SetGhostText(text)`, `ClearGhostText()`, `TextChanged`, `FocusChanged`. |
| `Commands` | `Keybind(commandID)`. |
| `Toast` | `Show({ title, description, variant, duration })`. |
| `I18n` | `T(key)`. |
| Window context | `id`, `options`, `CreateSignal()`, `GetService(name)`, `AddCommand(spec)`, `Disposing`. |

The controller's session key is `serverId\nsessionId`. Session matching requires the same id and compares `serverId` only when both sides provide it. `statusOf(session)` is `session.status`, or `"busy"` when `session.busy` is true, otherwise `"idle"`.

## GUI command

| Field | Value |
| --- | --- |
| `id` | `accept`; published as `opencode-next-prompt.accept`. |
| `title` | `Accept next-prompt suggestion` from `command.title`. |
| `description` | `Fill the composer with the predicted next message` from `command.description`. |
| `section` | `prompt`. |
| `bind` | `options.acceptKey`. |
| `editable` | `true`; the keybind fires while a text field has focus. |
| `enabled` | Reads the controller's change signal and returns `canAccept(Sessions.Routed())`. |
| `run` | `accept(true)`; returns `undefined` when the text was inserted and `false` otherwise. |

The ghost-text prefix is `[<key>] `, with the key from `Commands.Keybind("opencode-next-prompt.accept") ?? options.acceptKey`, so a user rebind in **Settings > Shortcuts** changes the displayed key. With `showAcceptKey: false` the prefix is omitted.

## GUI HTTP calls

All calls use `Server.RequestAsync` with `{ server: session.serverId, directory: session.directory, timeout }`. The timeout is in seconds, at least 1 and at most 300, derived from the remaining `timeoutMs`. Session ids in paths are encoded with `Server.EncodeUri`.

| Method | Path | Body | Response used |
| --- | --- | --- | --- |
| `GET` | `/api/session/{id}/message?order=desc&limit=30` | none | `data` array of messages; reversed into chronological order. |
| `POST` | `/api/session/{id}/generate` | `{ prompt }` | `data.text`, `data.tokens`, `data.cost`. |

`payload(response)` returns `undefined` when `response.ok` is false; when the body is an object with a `data` key it returns that value, otherwise the body itself. A non-string `text` produces no suggestion, and a failed response logs its message and returns `{ text: null }`. The response `text` goes through the shared strict JSON parser (64 KiB response cap and 240-character suggestion limit; see [Prediction protocol](../../../docs/PROTOCOL.md#output-parsing)). A routed session with `parentId` is a child/subagent session: `maybePredict` skips it and `canAccept` returns false. The transport logs `tokens`, `cost`, and cache read/write counts to the debug log without message or tool text. Every prediction increments a generation counter; results from an older generation return `{ text: null }`. The GUI predictor has no client-side abort; the app owns request timeouts.

## GUI server events

`Server.OnEvent("session.", { server: "*" })` delivers these session events; the controller ignores an event whose `data.sessionID` is not the routed session's id, or whose `serverId` differs from the routed session's `serverId` when both are present.

| Event | Action |
| --- | --- |
| `session.execution.started` | Invalidate; clear ghost text. |
| `session.compaction.started` | Invalidate; clear ghost text. |
| `session.revert.staged` | Invalidate; clear ghost text. |
| `session.revert.committed` | Invalidate; clear ghost text. |
| `session.revert.cleared` | Request a prediction. |
| `session.execution.succeeded` | Request a prediction. |
| `session.execution.interrupted` | Request a prediction. |
| `session.execution.failed` | Request a prediction. |
| `session.compaction.ended` | Request a prediction. |
| `session.idle` | Request a prediction. |
| `session.status` with `status.type === "idle"` | Request a prediction. |
| `session.status` with `status.type === "busy"` | Invalidate; clear ghost text. |
| `session.status` with another type | No action. |
| `session.deleted` | Invalidate; clear ghost text. |

`Sessions.Changed` also reacts to a changed status or session version: a non-idle status invalidates, and an idle status requests. The host sends a reduced session record (`id`, `directory`, `title`, `busy`, `status`, `version`, `cost`); the controller reads `messagesVersion` when present and falls back to `version`. `Sessions.RoutedChanged` invalidates and synchronizes ghost text.

## Implementation

GUI controller: [`packages/gui/src/controller.ts`](../src/controller.ts#L50). GUI transport: [`packages/gui/src/predict.ts`](../src/predict.ts#L47). Manifest: [`packages/gui/src/plugin.toml`](../src/plugin.toml#L1).
