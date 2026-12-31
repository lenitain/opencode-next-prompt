# Design

This document owns architecture and failure behavior. User procedures and field-level host schemas are outside its scope; see [Install and operate](INSTALL.md), the shared [Prediction protocol](PROTOCOL.md), and the host protocols: [Terminal](../packages/tui/docs/protocol.md) and [GUI](../packages/gui/docs/protocol.md).

opencode-next-prompt ships two packages from one repository with two host adapters. The terminal half runs in the TUI process; the GUI half runs as a Psychoscript window plugin in Rune Desktop and Web. Both own the same suggestion lifecycle, but they see different host services and therefore make different eligibility checks.

## Terms

A **suggestion** is one predicted next user message, or the absence of one for a turn. A **prediction** is the single model call that produces a suggestion. A **turn** is the latest user message and the assistant reply after it; its identity is the **turn key**, `userMessageID:assistantMessageID` or `userMessageID:` when the reply is missing.

A **decision point** is the state where no action is already waiting: the session is idle, no permission or form dialog is pending, and no message is queued. The **current session** is the terminal's routed session (or active tab) and the GUI half's routed session.

The **shared core** is `packages/core/src/state.ts`, `packages/core/src/conversation.ts`, `packages/core/src/options.ts`, `packages/core/src/usage.ts`, and `packages/core/src/errors.ts`. It does not import `node:fs` or `solid-js`, so the GUI bundle can evaluate it without a filesystem or the TUI's reactive runtime.

## Module ownership

| Module | Owns | Used by |
| --- | --- | --- |
| [`packages/core/src/state.ts`](../packages/core/src/state.ts#L22) | The suggestion state, generation counter, and subscriptions. | Both halves. |
| [`packages/core/src/conversation.ts`](../packages/core/src/conversation.ts#L20) | The prediction prompt, turn key, reply check, and prediction parsing. | Both halves. |
| [`packages/core/src/options.ts`](../packages/core/src/options.ts#L23) | Runtime option normalization and warning messages. | Both halves. |
| [`packages/core/src/usage.ts`](../packages/core/src/usage.ts#L1) | Prediction usage summary for diagnostics. | Both halves. |
| [`packages/core/src/errors.ts`](../packages/core/src/errors.ts#L1) | Error text extraction. | Both halves. |
| [`packages/tui/src/index.ts`](../packages/tui/src/index.ts#L20) | Terminal plugin setup, event subscriptions, decision point, and accept command. | TUI. |
| [`packages/tui/src/predict.ts`](../packages/tui/src/predict.ts#L37) | Terminal `session.generate` calls, timeout, and abort. | TUI. |
| [`packages/tui/src/ui.ts`](../packages/tui/src/ui.ts#L21) | Terminal placeholder rendering and shell-mode reading. | TUI. |
| [`packages/tui/src/editor.ts`](../packages/tui/src/editor.ts#L25) | Structural recognition of the prompt textarea. | TUI. |
| [`packages/gui/src/index.ts`](../packages/gui/src/index.ts#L12) | GUI window definition, warning toasts, and controller creation. | Desktop and Web. |
| [`packages/gui/src/controller.ts`](../packages/gui/src/controller.ts#L50) | GUI session, composer, event, and command wiring. | Desktop and Web. |
| [`packages/gui/src/predict.ts`](../packages/gui/src/predict.ts#L47) | GUI HTTP prediction call and timeout. | Desktop and Web. |
| [`packages/core/src/debug.ts`](../packages/core/src/debug.ts#L1) / [`packages/tui/src/debug-node.ts`](../packages/tui/src/debug-node.ts#L1) | Opt-in logging with explicit host enablement; the terminal installs the file sink and reads `NEXT_PROMPT_DEBUG`, the GUI half keeps debug logging off with `console.debug` as its fallback sink. | Both halves. |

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

The store is a plain pub/sub object, not a Solid signal. A plugin loaded at runtime resolves Solid's server build under Bun's node conditions, and the plugin's copy of Solid is never the TUI's copy; a reactive effect created there would not run. The placeholder controller subscribes to the store instead.

`failed` records that the turn has no suggestion. A repeated idle event for the same turn key sees a non-idle state with the same key and returns without another call, which is how the no-retry rule is enforced.

## Triggers and invalidation

The terminal half starts a prediction from five idle signals: `session.execution.succeeded`, `session.execution.interrupted`, `session.execution.failed`, `session.compaction.ended`, and `session.idle`, plus `session.status` with `idle` and `session.revert.cleared`. It filters each event to the current session and calls `syncActiveSession` first, so a route that changed without an event still updates the active session.

The terminal half invalidates on `session.status` with `busy`, `session.execution.started`, `session.compaction.started`, `session.revert.staged`, `session.revert.committed`, `session.deleted`, and `tui.session.select`. Invalidation discards the store and calls `predictor.dispose()`, which increments the run id and aborts the active request; a late result cannot win.

The GUI half watches `Sessions.Changed` and `Sessions.RoutedChanged`, plus `Server.OnEvent("session.", { server: "*" })` filtered by server id and routed session id. A non-idle status invalidates; an idle status or a completed turn requests; a route change invalidates and synchronizes the ghost text. The full event-to-action table is in the [GUI host protocol](../packages/gui/docs/protocol.md#gui-server-events); the terminal table is in the [Terminal host protocol](../packages/tui/docs/protocol.md#terminal-events).

## Decision point

The terminal `decisionPoint(sessionID)` returns a reason string or `undefined`:

- the session status must be `idle`;
- only a root session is sampled: a session with `parentID` is a child/subagent thread and gets no suggestion;
- permissions are checked for the session and its `family`, matching the session view for a root;
- forms are checked at the session's location under the `global` key and for each member session;
- `session.pending.list(sessionID)` must be empty.

Short-circuiting is deliberate: the first reason is logged, and no prediction starts when the next action is already decided. The GUI half has no permission, form, or pending lists in its window context; `statusOf(session)` is the decision point, and any non-idle status discards the suggestion. A session with `parentId` is a child/subagent thread; the GUI skips it and disables acceptance for it.

Typing, focus changes, and shell mode are visibility concerns. They hide a ready suggestion but do not cancel an in-flight call or discard the store. A draft in the prompt is not a decision point either: the prediction still runs, and clearing the draft reveals it.

## Prediction run

The terminal request flow is:

1. Run `decisionPoint`: the session must be an idle root session with no pending permission, form, or queued message.
2. Read the current session's messages and compute the turn key; skip when there is no user message or no assistant reply after the latest user message (`latestTurnHasReply`).
3. Call `beginPredict`; a non-idle store skips the request.
4. Call `session.generate` on the source session with `buildPrompt()` and race it against `timeoutMs`. The timeout aborts the controller.
5. Log `tokens`, `cost`, and cache read/write counts through `predictionUsage` without logging message or tool text.
6. Settle the result; `parsePrediction` maps the raw text to a suggestion or `null`.

A run id drops results from an older request, and `dispose()` increments it before aborting. There is no second attempt: a suggestion that misses the decision point is worthless.

The GUI request flow is:

1. Read the routed session; require `statusOf(session) === "idle"` and no `parentId`.
2. Fetch the last 30 messages with `GET /api/session/{id}/message?order=desc&limit=30` and reverse them; re-check that the route is unchanged.
3. Compute the turn key and require the latest turn to have an assistant reply.
4. Call `beginPredict` and post `/api/session/{id}/generate` with `buildPrompt()` and `timeoutMs`.
5. A generation counter drops late results. The app owns request timeouts, and there is no client-side abort.

The request carries the session's complete history, instructions, tools, model, agent, and variant, so its prefix matches the next turn and the provider can reuse the prompt cache. `session.generate` performs one model call without executing tools, writing messages, or emitting execution events, and its tokens and cost count toward the source session's totals.

## Prediction instruction

`buildPrompt` returns one app-generated user message modeled on Codex's fallback prompt: the activation paragraph states that the request is not written by the user and that the suggestion will appear in the empty composer without being sent automatically; the prediction rules cover operations on already-produced material and ask for one message of at most 240 characters; the final paragraph requires one JSON object `{"suggestion": string | null}` with no extra keys and forbids tool calls. The source session already holds the conversation, so no transcript is embedded. The exact text and the strict parser are in [Protocol](PROTOCOL.md#prediction-prompt); the parser caps the raw response at 64 KiB, rejects extra keys, non-string suggestions, control characters, Unicode line separators, and text over 240 code points.

## Terminal rendering and input

`createPlaceholderController` writes the suggestion into the focused textarea's `placeholder`. The marker is ` [<key>] `, where arrow keys are displayed as `→`, `←`, `↑`, and `↓`; other key names are shown as written. With `showAcceptKey: false` the marker is empty and the placeholder is the suggestion text alone. The controller recognizes its own placeholder by comparing it with the exact string it last wrote, not by the marker, so the check also holds without a marker. Before the first overwrite it saves the host's placeholder and restores it when the suggestion is discarded, the editor changes, or the plugin unloads.

The controller applies the placeholder on store changes, on the renderer's `focused_editor` event, and on every frame while a suggestion is `ready`. The host rewrites its placeholder from its own reactive memo on session switches, resizes, and shell changes; the frame reconciler restores the marker within one paint. When the state is not `ready`, frames do nothing.

`asPromptTextarea` recognizes the prompt by structure, not `instanceof`: the opencode binary bundles its own copy of `@opentui/core`, so class identity across the plugin boundary never matches. A member is accepted when it is not destroyed, exposes a string `plainText`, and has `insertText`, `gotoBufferEnd`, and `invalidateIntrinsicSize`. A `maxLength` property marks a single-line `InputRenderable` and is rejected, so dialog and form fields never receive the suggestion.

`createPromptMode` subscribes to the `prompt.footer` slot and reads `sessionID` and `mode` at decision time. Shell mode is a field inside the prompt component, not a keymap mode; `!` flips it while the keymap stays in `base`. A missing footer or a footer for another session is treated as normal mode.

The accept command is registered from the `app` slot, because `context.keymap.layer` resolves through `useContext` and needs a live Solid owner inside the component tree. The app slot is always mounted and has one instance per TUI session, so per-tab prompt footers cannot duplicate the command. The layer has priority 1000, command id `opencode-next-prompt.accept`, and `bind: options.acceptKey`. Its `enabled` check runs `suggestionToAccept()`: a `ready` suggestion for the current session, keymap mode `base`, no decision-point blocker, not shell mode, and a focused empty prompt. `run` inserts the text, schedules a size invalidation, moves to the end of the buffer, and requests a render. The suggestion stays `ready`.

## Desktop rendering and input

The GUI half runs this controller in both OpenCode Desktop and OpenCode Web.

`plugin.defineWindow` normalizes options and shows a warning toast for each invalid option. `createGuiController` obtains `Sessions`, `Server`, `Composer`, `Commands`, and `I18n`, creates a host signal for reactive consumers, and owns the store and predictor.

`sessionKey` is `serverId\nsessionId`; the GUI store therefore distinguishes the same session id on different servers. `statusOf(session)` reads `session.status`, falling back to `session.busy`. `maybePredict` skips a routed session with `parentId` (a child/subagent thread), fetches messages over the routed session's server and directory with a request timeout derived from `timeoutMs` and capped at 1–300 seconds, then posts the prediction to `/api/session/{id}/generate`.

`syncGhost` computes the desired ghost text as `[<key>] <text>`, or `<text>` alone with `showAcceptKey: false`, and writes it with `Composer.SetGhostText`; clearing uses `Composer.ClearGhostText`. The key comes from `Commands.Keybind("opencode-next-prompt.accept")`, falling back to `options.acceptKey`. Ghost text is shown only when the routed session has a `ready` suggestion, the composer is active, the session is idle, and the composer is empty. The controller keeps the last written ghost string and skips redundant writes.

`canAccept` requires a non-null routed root session (no `parentId`), a `ready` suggestion for that session key, an active composer, an idle session, and empty composer text. `accept(requireFocus)` additionally requires composer focus when called from the keybind, inserts the text, focuses the composer, and leaves the suggestion ready. `ctx.AddCommand` registers id `accept`; the manifest id prefixes it, so the published command is `opencode-next-prompt.accept`. It uses `section: "prompt"`, `bind: options.acceptKey`, `editable: true`, an `enabled` callback that reads the change signal, and `run: () => accept(true) ? undefined : false`.

## Failure mapping

| Failure | Result | State |
| --- | --- | --- |
| Invalid option value | Warning toast; default used. | Setup continues. |
| Child/subagent session | No request; no suggestion. | Stays `idle`. |
| Invalid, oversized, or non-JSON prediction output | No suggestion; parser returns `null`. | `failed` for the turn. |
| Prediction error | No suggestion; debug line. | `failed` for the turn. |
| Prediction timeout | No suggestion; controller aborted. | `failed` for the turn. |
| Late result after invalidation | Dropped by run id, generation, or turn key. | Whatever the new state is. |
| Missing or changed host editor/slot | Placeholder or accept may stop working; there is no fallback adapter. | Depends on the state. |

## Decisions

The turn, not the user's last action, owns the suggestion. This is why accepting, deleting the accepted text, and refocusing all converge on the same `ready` state. A separate "accepted" state would need to decide when it becomes un-accepted; the turn key makes that unnecessary.

One call and no retry are deliberate. A prediction that arrives after the decision point has changed is not useful, and a retry can duplicate cost while the user has already moved on. The prediction runs through `session.generate` on the source session, keeping the session's complete history, instructions, tools, model, agent, and variant so the request shares the next turn's cacheable prefix without executing tools or writing history; its usage counts toward the source session. Only root sessions are sampled, and the strict JSON parser with 240-character and 64 KiB caps follows Codex's suggestion contract. There is no server-side expected-turn check: the client drops stale results by turn key, generation, and events, but a request sent just before a new user message can still finish and add usage to the source session. Suggestions are only shown at the prompt or composer and are never sent automatically.

The terminal renders through the placeholder because the host has no inline-hint slot. This is the strongest structural dependency in the project: the controller needs a focused multi-line textarea that accepts string placeholders, the `app` slot for the keymap layer, and `prompt.footer` for shell mode. The tests cover these shapes, and a host change that removes them requires an adapter change, not a behavior change.

The GUI half renders ghost text rather than a composer pill because the composer API exposes `SetGhostText` and `ClearGhostText`; the suggestion remains inline with the input. The GUI command is editable so it can fire while the composer has focus, and its `enabled` callback keeps the key from being consumed when the composer is not empty.

The GUI half loads from the connected server in Desktop and Web, including a remote `opencode serve` instance. Discovery, secrets, trust records, and live reloads are scoped per server, so switching servers keeps each server's package set separate. The terminal half is independent and stays active against remote servers.

## Boundaries

The project does not persist suggestions. Restarting OpenCode, reloading the plugin, or switching sessions discards them; the next turn predicts again.

It does not predict for multiple sessions at once. The terminal tracks the routed session or active tab; the GUI half tracks `Sessions.Routed()`. A background session that becomes idle does not produce a suggestion until it is routed. Child/subagent sessions are never predicted; only root sessions receive suggestions.

It does not retry, back off, or queue predictions. A `failed` turn is final until the conversation changes — a new turn, a cleared revert, or a compaction end — and that new turn key is predicted.

The terminal half depends on host behavior that is not a stable public slot contract: placeholder semantics, the structural editor shape, the `app` slot's Solid owner, and the `prompt.footer` input. The GUI half depends on Psychoscript contract 1.22, the `server-write` capability, and the connected server connection (local or remote).

## Roadmap

Replace the structural placeholder adapter if the host adds an inline hint slot. Keep the supported OpenCode floor at the latest host the plugin is tested against rather than adding branches for older plugin APIs.

## References

The shared prompt format, parser, and option schema are in [Prediction protocol](PROTOCOL.md). Host interfaces and transport details are in the [Terminal host protocol](../packages/tui/docs/protocol.md) and [GUI host protocol](../packages/gui/docs/protocol.md). User-visible behavior is in [User guide](SPEC.md). Build and release workflow is in [Contributing](CONTRIBUTING.md).
