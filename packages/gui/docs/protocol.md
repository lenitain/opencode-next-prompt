# GUI host protocol (Desktop and Web)

This document owns the Psychoscript GUI host surface for `opencode-next-prompt-gui`: manifest, services, accept command, HTTP calls, and server events. It runs in both OpenCode Desktop and OpenCode Web. The shared prediction protocol is in [Prediction protocol](../../../docs/PROTOCOL.md); user behavior is in [User guide](../../../docs/SPEC.md).

## Manifest

| Key | Value in this checkout |
| --- | --- |
| `id` | `opencode-next-prompt` |
| `name` | `Next Prompt` |
| `version` | Injected from `packages/gui/package.json` (currently `0.1.0`). |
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

The controller's session key is `serverId\nsessionId`. `statusOf(session)` is `session.status`, or `"busy"` when `session.busy` is true, otherwise `"idle"`.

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

The ghost-text prefix uses `Commands.Keybind("opencode-next-prompt.accept") ?? options.acceptKey`, so a user rebind in **Settings > Shortcuts** changes the displayed key. With `showAcceptKey: false` the prefix is omitted.

## GUI HTTP calls

All calls use `Server.RequestAsync` with `{ server: session.serverId, directory: session.directory, timeout }`. The timeout is in seconds, at least 1 and at most 300, derived from the remaining `timeoutMs`; helper cleanup uses 5 seconds. Session ids in paths are encoded with `Server.EncodeUri`.

| Method | Path | Body | Response used |
| --- | --- | --- | --- |
| `GET` | `/api/session/{id}/message?order=desc&limit=30` | none | `data` array of messages; reversed into chronological order. |
| `GET` | `/api/agent` | none | `data` array of agents. |
| `GET` | `/api/model` | none | `data` array of models. |
| `POST` | `/api/session` | `{ parentID, title: "next-prompt-suggestion", agent?, model?, permissions: [{ action: "*", resource: "*", effect: "deny" }] }` | `data.id` for the helper. |
| `POST` | `/api/session/{helperID}/generate` | `{ prompt }` | `data.text`. |
| `DELETE` | `/api/session/{helperID}` | none | No body; cleanup only. |

`payload(response)` returns `undefined` when `response.ok` is false; when the body is an object with a `data` key it returns that value, otherwise the body itself. A missing helper id or non-string `text` produces no suggestion. Every prediction increments a generation counter; results from an older generation return `{ text: null }`. The GUI predictor has no client-side abort; a create response that never arrives can leave a helper behind, and cleanup only runs when the id is known.

## GUI server events

`Server.OnEvent("session.", { server: "*" })` delivers these events; the controller ignores an event whose `serverId` is not the routed session's server or whose `data.sessionID` is not the routed session's id.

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

`Sessions.Changed` also reacts to a changed status or `messagesVersion`: a non-idle status invalidates, and an idle status requests. `Sessions.RoutedChanged` invalidates and synchronizes ghost text.

## Implementation

GUI controller: [`packages/gui/src/controller.ts`](../src/controller.ts#L50). GUI transport: [`packages/gui/src/predict.ts`](../src/predict.ts#L43). Manifest: [`packages/gui/src/plugin.toml`](../src/plugin.toml#L1).
