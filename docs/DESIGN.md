# Design

This document owns architecture and failure behavior. User procedures and field-level host schemas are outside its scope; see [Install and operate](INSTALL.md), the shared [Prediction protocol](PROTOCOL.md), and the host protocols: [Terminal](../packages/tui/docs/protocol.md) and [GUI](../packages/gui/docs/protocol.md).

opencode-next-prompt ships two packages from one repository with two host adapters. The terminal half runs in the TUI process; the GUI half runs as a Psychoscript window plugin in Rune Desktop and Web. Both own the same suggestion lifecycle, but they see different host services and therefore make different eligibility checks.

## Terms

A **suggestion** is one predicted next user message, or the absence of one for a turn. A **prediction** is the single model call that produces a suggestion. A **turn** is the latest user message and the assistant reply after it; its identity is the **turn key**, `userMessageID:assistantMessageID` or `userMessageID:` when the reply is missing.

A **decision point** is the state where no action is already waiting: the session is idle, no permission or form dialog is pending, and no message is queued. A **helper session** is the disposable, tool-denied child session created for one prediction. The **current session** is the terminal's routed session (or active tab) and the GUI half's routed session.

The **shared core** is `packages/core/src/state.ts`, `packages/core/src/conversation.ts`, `packages/core/src/model.ts`, `packages/core/src/options.ts`, and `packages/core/src/errors.ts`. It does not import `node:fs` or `solid-js`, so the GUI bundle can evaluate it without a filesystem or the TUI's reactive runtime.

## Module ownership

| Module | Owns | Used by |
| --- | --- | --- |
| [`packages/core/src/state.ts`](../packages/core/src/state.ts#L22) | The suggestion state, generation counter, and subscriptions. | Both halves. |
| [`packages/core/src/conversation.ts`](../packages/core/src/conversation.ts#L53) | Message selection, budgets, prompt XML, prediction parsing, and the turn key. | Both halves. |
| [`packages/core/src/model.ts`](../packages/core/src/model.ts#L49) | Model resolution, validation, and variant selection. | Both halves. |
| [`packages/core/src/options.ts`](../packages/core/src/options.ts#L30) | Runtime option normalization and warning messages. | Both halves. |
| [`packages/tui/src/index.ts`](../packages/tui/src/index.ts#L22) | Terminal plugin setup, event subscriptions, decision point, accept command, and auto-submit dispatch. | TUI. |
| [`packages/tui/src/predict.ts`](../packages/tui/src/predict.ts#L46) | Terminal helper-session calls, timeout, abort, and cleanup. | TUI. |
| [`packages/tui/src/ui.ts`](../packages/tui/src/ui.ts#L21) | Terminal placeholder rendering and shell-mode reading. | TUI. |
| [`packages/tui/src/editor.ts`](../packages/tui/src/editor.ts#L25) | Structural recognition of the prompt textarea. | TUI. |
| [`packages/tui/src/auto-submit.ts`](../packages/tui/src/auto-submit.ts#L24) | One timer per ready suggestion. | TUI. |
| [`packages/gui/src/index.ts`](../packages/gui/src/index.ts#L12) | GUI window definition, warning toasts, and controller creation. | Desktop and Web. |
| [`packages/gui/src/controller.ts`](../packages/gui/src/controller.ts#L50) | GUI session, composer, event, and command wiring. | Desktop and Web. |
| [`packages/gui/src/predict.ts`](../packages/gui/src/predict.ts#L43) | GUI HTTP prediction calls and cleanup. | Desktop and Web. |
| [`packages/core/src/debug.ts`](../packages/core/src/debug.ts#L35) / [`packages/tui/src/debug-node.ts`](../packages/tui/src/debug-node.ts#L1) | Opt-in logging; the terminal installs the file sink, the GUI half keeps `console.debug`. | Both halves. |

The terminal build bundles `packages/tui/src/index.ts` and the shared core into `packages/tui/dist/index.js`; the GUI build copies the manifest and locales and bundles `packages/gui/src/index.ts` with the shared core into `packages/gui/gui/index.js` as CommonJS. Host-specific code stays in its half; shared modules live in `packages/core/src` and take plain values and host-neutral types. Both packages are built from this one repository; `opencode-next-prompt-tui` carries only `dist/` and `tui.js`, and `opencode-next-prompt-gui` carries only `gui/`.

## Suggestion state machine

```text
idle ──beginPredict──▶ predicting ──settle(text)──▶ ready
                          │
                          ├──settle(null)──▶ failed
                          │
any state ──discard───────┴──▶ idle
```

`createSuggestionStore` keeps one state, one generation counter, and a listener set. `beginPredict(sessionID, turnKey)` succeeds only from `idle`, increments the generation, and returns it; a second request for the same turn finds the store busy or settled and is skipped. `settle(generation, turnKey, text)` applies only while the state is `predicting`, the generation matches, and the turn key matches; any other result is stale and dropped. `discard()` increments the generation and returns to `idle`.

The state is keyed by the turn, not by what the user did with the suggestion. Accepting does not consume a `ready` suggestion; typing over it or hiding it behind a dialog does not change it. A new turn, revert, compaction, session switch, or explicit invalidation calls `discard`, so the old text cannot reappear in a new decision situation.

The store is a plain pub/sub object, not a Solid signal. A plugin loaded at runtime resolves Solid's server build under Bun's node conditions, and the plugin's copy of Solid is never the TUI's copy; a reactive effect created there would not run. The placeholder controller and auto-submit timer subscribe to the store instead.

`failed` records that the turn has no suggestion. A repeated idle event for the same turn key sees a non-idle state with the same key and returns without another call, which is how the no-retry rule is enforced.

## Triggers and invalidation

The terminal half starts a prediction from five idle signals: `session.execution.succeeded`, `session.execution.interrupted`, `session.execution.failed`, `session.compaction.ended`, and `session.idle`, plus `session.status` with `idle` and `session.revert.cleared`. It filters each event to the current session and calls `syncActiveSession` first, so a route that changed without an event still updates the active session and resets the model notices.

The terminal half invalidates on `session.status` with `busy`, `session.execution.started`, `session.compaction.started`, `session.revert.staged`, `session.revert.committed`, `session.deleted`, and `tui.session.select`. Invalidation discards the store and calls `predictor.dispose()`, which increments the run id and aborts the active request; a late result cannot win.

The GUI half watches `Sessions.Changed` and `Sessions.RoutedChanged`, plus `Server.OnEvent("session.", { server: "*" })` filtered by server id and routed session id. A non-idle status invalidates; an idle status or a completed turn requests; a route change invalidates and synchronizes the ghost text. The full event-to-action table is in the [GUI host protocol](../packages/gui/docs/protocol.md#gui-server-events); the terminal table is in the [Terminal host protocol](../packages/tui/docs/protocol.md#terminal-events).

## Decision point

The terminal `decisionPoint(sessionID)` returns a reason string or `undefined`:

- the session status must be `idle`;
- permissions are checked for the session itself when it has a `parentID`, otherwise for the session and its `family`; the view shows a child's own permission but a root's whole family, so the check mirrors that scope;
- forms are checked at the session's location under the `global` key and for each member session;
- `session.pending.list(sessionID)` must be empty.

Short-circuiting is deliberate: the first reason is logged, and no prediction starts when the next action is already decided. The GUI half has no permission, form, or pending lists in its window context; `statusOf(session)` is the decision point, and any non-idle status discards the suggestion.

Typing, focus changes, and shell mode are visibility concerns. They hide a ready suggestion but do not cancel an in-flight call or discard the store. A draft in the prompt is not a decision point either: the prediction still runs, and clearing the draft reveals it.

## Prediction run

The terminal request flow is:

1. Read the current session's messages and compute the turn key; skip when there is no user message or no assistant reply after the latest user message.
2. Collect the conversation and resolve the prediction model. A model issue produces one error toast and stops before a helper is created.
3. Call `beginPredict`; a non-idle store skips the request.
4. Create a helper session with `parentID`, the title `next-prompt-suggestion`, the optional `next-prompt` agent, the optional model, and `permissions: [{ action: "*", resource: "*", effect: "deny" }]`.
5. Call `session.generate` with the prompt and race it against `timeoutMs`. The timeout aborts the controller.
6. Settle the result; `parsePrediction` maps the raw text to a suggestion or `null`.
7. Remove the helper with a 5-second timeout in `finally`. Cleanup is idempotent and also runs when creation resolves after the deadline.

A run id drops results from an older request, and `dispose()` increments it before aborting. There is no second attempt and no fallback to the active session or a global generate call: a suggestion that misses the decision point is worthless.

The GUI request flow is:

1. Read the routed session; require `statusOf(session) === "idle"`.
2. Fetch the last 30 messages with `GET /api/session/{id}/message?order=desc&limit=30` and reverse them; re-check that the route is unchanged.
3. Compute the turn key, collect the conversation, and require the latest turn to be an assistant reply.
4. Fetch agents and models; re-check the route; resolve the model from `session.providerId/modelId/variant` and the fetched catalogs.
5. Call `beginPredict`, then `POST /api/session` for the helper, `POST /api/session/{helper}/generate`, and `DELETE /api/session/{helper}` in `finally`.
6. A generation counter drops late results. The app owns request timeouts, and there is no client-side abort; a create response that never arrives can leave a helper behind.

The helper inherits the active session's exact location through `parentID`, so project-scoped providers and models resolve. Deny-all permissions strip tools, skills, and MCP instructions from the request. `session.generate` writes no messages and emits no execution events, so the main conversation is never modified.

## Context construction

`collectConversation` starts from the last user message with non-empty cleaned text. It then finds the latest assistant message after that user message with non-empty assistant text. If either is missing, the terminal skips the prediction. Up to six earlier messages are kept, newest first, then unshifted into order.

Fenced code is replaced everywhere with `[code: N lines, language]`. Older assistant turns keep only their last prose paragraph, skipping a paragraph that starts with `[code:` or consists only of table rows. The latest assistant reply is clipped with a tail allowance, so its ending — the question, proposal, or result the user is about to answer — always survives the budget. There is no session origin anchor: the first message is often a dead topic, and stale context would pull the prediction backwards. The per-part character budgets are in [Protocol](PROTOCOL.md#prediction-prompt).

The tool fact is the last tool part with a status other than `running` or `streaming`, scanning assistant messages newest first. Its name and `completed`/`error` status are always sent; its input and output are added only when `includeToolContext` is true. Output comes from `state.content` text or file markers, then `metadata.output` as a string, then the error message, then the status.

Text is stripped of `<think>` blocks, ANSI escapes, and control characters. The transcript is XML-escaped and introduced as untrusted data. The exact prompt template, escaping rules, and parser are in [Protocol](PROTOCOL.md#prediction-prompt).

## Model resolution

`resolvePredictionModel` validates every explicitly configured model before a call:

| Priority | Source | On failure |
| --- | --- | --- |
| 1 | `options.model` | Error toast; no call. |
| 2 | `agents["next-prompt"].model` or `next_prompt` | Error toast; no call. |
| 3 | `agents.title.model` | Warning toast; fall back to the session model. |
| 4 | Session model | No explicit model; the request omits it and the host default may apply. |

`parseSpec` accepts `provider/model#variant`, `provider/model`, and a bare model id. A bare id takes the session provider first, then the provider of a configured `next-prompt` or `title` agent, then the only provider in the catalog that carries the model. A model matches on `id`, `modelID`, or `canonical`. When the catalog is not synced (`models` is undefined), an explicit provider/model is accepted without a lookup; when providers are available, an unknown provider is still an error.

The `variant` option overrides a variant embedded in the model spec or agent model. `"default"` disables variants entirely. Without an explicit variant, the model's variants are sorted by `none`, `minimal`, `min`, `low`, `medium`, `high`, `xhigh`, `max`; the first is used, and unknown names sort after the known ones. A requested variant is validated when the model advertises variants; a model with no variant list accepts the request.

The terminal passes `Context.data` at the session's location. The GUI half builds the same `ModelCatalog` shape from `GET /api/model`, `GET /api/agent`, and the routed session's `providerId`, `modelId`, and `variant`. Both call the same resolver, so source order and error text match.

## Terminal rendering and input

`createPlaceholderController` writes the suggestion into the focused textarea's `placeholder`. The marker is ` [<key>] `, where arrow keys are displayed as `→`, `←`, `↑`, and `↓`; other key names are shown as written. With `showAcceptKey: false` the marker is empty and the placeholder is the suggestion text alone. The controller recognizes its own placeholder by comparing it with the exact string it last wrote, not by the marker, so the check also holds without a marker. Before the first overwrite it saves the host's placeholder and restores it when the suggestion is discarded, the editor changes, or the plugin unloads.

The controller applies the placeholder on store changes, on the renderer's `focused_editor` event, and on every frame while a suggestion is `ready`. The host rewrites its placeholder from its own reactive memo on session switches, resizes, and shell changes; the frame reconciler restores the marker within one paint. When the state is not `ready`, frames do nothing.

`asPromptTextarea` recognizes the prompt by structure, not `instanceof`: the opencode binary bundles its own copy of `@opentui/core`, so class identity across the plugin boundary never matches. A member is accepted when it is not destroyed, exposes a string `plainText`, and has `insertText`, `gotoBufferEnd`, and `invalidateIntrinsicSize`. A `maxLength` property marks a single-line `InputRenderable` and is rejected, so dialog and form fields never receive the suggestion.

`createPromptMode` subscribes to the `prompt.footer` slot and reads `sessionID` and `mode` at decision time. Shell mode is a field inside the prompt component, not a keymap mode; `!` flips it while the keymap stays in `base`. A missing footer or a footer for another session is treated as normal mode.

The accept command is registered from the `app` slot, because `context.keymap.layer` resolves through `useContext` and needs a live Solid owner inside the component tree. The app slot is always mounted and has one instance per TUI session, so per-tab prompt footers cannot duplicate the command. The layer has priority 1000, command id `opencode-next-prompt.accept`, and `bind: options.acceptKey`. Its `enabled` check runs `suggestionToAccept()`: a `ready` suggestion for the current session, keymap mode `base`, no decision-point blocker, not shell mode, and a focused empty prompt. `run` inserts the text, schedules a size invalidation, moves to the end of the buffer, and requests a render. The suggestion stays `ready`.

`createAutoSubmit` arms one timer when the store becomes `ready`. Keypresses and pastes call `cancel`, which clears the timer but leaves the suggestion ready. When the timer fires, `runAutoSubmit` re-checks the suggestion's session and turn, the current session, the decision point, shell mode, focus, and an empty prompt; it then inserts the text and dispatches `prompt.submit`, the host command behind Enter. A guard failure logs a reason and submits nothing; the timer is not re-armed.

## Desktop rendering and input

The GUI half runs this controller in both OpenCode Desktop and OpenCode Web.

`plugin.defineWindow` normalizes options, shows a warning toast for each invalid option, and warns once when `autoSubmit` is enabled. `createGuiController` obtains `Sessions`, `Server`, `Composer`, `Toast`, `Commands`, and `I18n`, creates a host signal for reactive consumers, and owns the store and predictor.

`sessionKey` is `serverId\nsessionId`; the GUI store therefore distinguishes the same session id on different servers. `statusOf(session)` reads `session.status`, falling back to `session.busy`. `maybePredict` fetches messages, agents, and models over the routed session's server and directory, with a request timeout derived from `timeoutMs` and capped at 1–300 seconds.

`syncGhost` computes the desired ghost text as `<key> <text>`, or `<text>` alone with `showAcceptKey: false`, and writes it with `Composer.SetGhostText`; clearing uses `Composer.ClearGhostText`. The key comes from `Commands.Keybind("opencode-next-prompt.accept")`, falling back to `options.acceptKey`. Ghost text is shown only when the routed session has a `ready` suggestion, the composer is active, the session is idle, and the composer is empty. The controller keeps the last written ghost string and skips redundant writes.

`canAccept` requires a non-null routed session, a `ready` suggestion for that session key, an active composer, an idle session, and empty composer text. `accept(requireFocus)` additionally requires composer focus when called from the keybind, inserts the text, focuses the composer, and leaves the suggestion ready. `ctx.AddCommand` registers id `accept`; the manifest id prefixes it, so the published command is `opencode-next-prompt.accept`. It uses `section: "prompt"`, `bind: options.acceptKey`, `editable: true`, an `enabled` callback that reads the change signal, and `run: () => accept(true) ? undefined : false`.

## Failure mapping

| Failure | Result | State |
| --- | --- | --- |
| Invalid option value | Warning toast; default used. | Setup continues. |
| Invalid `options.model` or `next-prompt` model | Error toast; no helper call. | Store stays `idle`. |
| Invalid `title` model | Warning toast; session model used. | Prediction continues on the fallback. |
| Helper creation or generation error | No suggestion; debug line. | `failed` for the turn. |
| Prediction timeout | No suggestion; controller aborted; helper removed. | `failed` for the turn. |
| Late result after invalidation | Dropped by run id, generation, or turn key. | Whatever the new state is. |
| Helper cleanup failure | Debug line only; user-visible result unchanged. | Unchanged. |
| GUI create response lost | Helper may remain; late result dropped by generation. | `failed` or stale result dropped. |
| Auto-submit guard fails | Nothing submitted; suggestion remains `ready`. | `ready`. |
| Missing or changed host editor/slot | Placeholder or accept may stop working; there is no fallback adapter. | Depends on the state. |

## Decisions

The turn, not the user's last action, owns the suggestion. This is why accepting, deleting the accepted text, and refocusing all converge on the same `ready` state. A separate "accepted" state would need to decide when it becomes un-accepted; the turn key makes that unnecessary.

One call and no retry are deliberate. A prediction that arrives after the decision point has changed is not useful, and a retry can duplicate cost while the user has already moved on. The helper session isolates the call: it inherits location and model resolution, denies all tools, writes no messages, and is removed after the call.

The terminal renders through the placeholder because the host has no inline-hint slot. This is the strongest structural dependency in the project: the controller needs a focused multi-line textarea that accepts string placeholders, the `app` slot for the keymap layer, and `prompt.footer` for shell mode. The tests cover these shapes, and a host change that removes them requires an adapter change, not a behavior change.

The GUI half renders ghost text rather than a composer pill because the composer API exposes `SetGhostText` and `ClearGhostText`; the suggestion remains inline with the input. The GUI command is editable so it can fire while the composer has focus, and its `enabled` callback keeps the key from being consumed when the composer is not empty.

`autoSubmit` stays terminal-only because the GUI composer API has no submit action. The GUI half reports the unsupported option instead of emulating Enter.

The GUI half loads from the connected server in Desktop and Web, including a remote `opencode serve` instance. Discovery, secrets, trust records, and live reloads are scoped per server, so switching servers keeps each server's package set separate. The terminal half is independent and stays active against remote servers.

## Boundaries

The project does not persist suggestions. Restarting OpenCode, reloading the plugin, or switching sessions discards them; the next turn predicts again.

It does not predict for multiple sessions at once. The terminal tracks the routed session or active tab; the GUI half tracks `Sessions.Routed()`. A background session that becomes idle does not produce a suggestion until it is routed.

It does not retry, back off, or queue predictions. A `failed` turn is final until the conversation changes — a new turn, a cleared revert, or a compaction end — and that new turn key is predicted.

The terminal half depends on host behavior that is not a stable public slot contract: placeholder semantics, the structural editor shape, the `app` slot's Solid owner, and the `prompt.footer` input. The GUI half depends on Psychoscript contract 1.22, the `server-write` capability, and the connected server connection (local or remote).

## Roadmap

Add GUI auto-submit if the composer API exposes a submit action. Replace the structural placeholder adapter if the host adds an inline hint slot. Keep the supported OpenCode floor at the latest host the plugin is tested against rather than adding branches for older plugin APIs.

## References

The shared prompt format, parser, and option schema are in [Prediction protocol](PROTOCOL.md). Host interfaces and transport details are in the [Terminal host protocol](../packages/tui/docs/protocol.md) and [GUI host protocol](../packages/gui/docs/protocol.md). User-visible behavior is in [User guide](SPEC.md). Build and release workflow is in [Contributing](CONTRIBUTING.md).
