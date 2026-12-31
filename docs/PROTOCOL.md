# Prediction protocol

This document owns the shared prediction protocol for both halves of opencode-next-prompt: plugin parts, suggestion state, prompt format, output parsing, options, and version and security rules. User behavior and design rationale are in [User guide](SPEC.md) and [Design](DESIGN.md).

`opencode-next-prompt-tui` `0.2.0` and `opencode-next-prompt-gui` `0.2.1` ship the two packages; both declare OpenCode 2.6.6 or later, and the GUI manifest targets contract 1.22. Host-specific interfaces live in the package protocol docs:

- [Terminal host protocol](../packages/tui/docs/protocol.md)
- [GUI host protocol (Desktop and Web)](../packages/gui/docs/protocol.md)

## Plugin parts

Each package has one export and no server part:

| Package | Export | Target | Runtime |
| --- | --- | --- | --- |
| `opencode-next-prompt-tui` | `./tui` | `packages/tui/dist/index.js` | OpenCode terminal, via `@opencode/plugin/tui`. |
| `opencode-next-prompt-gui` | `./gui-experimental` | `packages/gui/gui/plugin.toml` | Rune Desktop and Web, as a Psychoscript window plugin. |

The terminal plugin id is `opencode-next-prompt` from `Plugin.define`. The GUI manifest uses the same id; the host prefixes its commands as `<id>.<command>`, producing `opencode-next-prompt.accept`.

## Shared prediction protocol

Both halves share these state fields, prediction prompt rules, output parser, option schema, and version floor.

## Suggestion state

| Kind | Fields | Meaning |
| --- | --- | --- |
| `idle` | none | No suggestion for the current session. |
| `predicting` | `sessionID`, `turnKey`, `generation` | One request is running. |
| `ready` | `sessionID`, `turnKey`, `text`, `generation` | A suggestion is available. |
| `failed` | `sessionID`, `turnKey`, `generation` | The turn has no suggestion. |

`beginPredict` succeeds only from `idle` and returns the new generation or `null`. `settle` requires `predicting`, the same generation, and the same turn key; otherwise the result is stale. `discard` increments the generation and returns to `idle`.

The terminal store's `sessionID` is the OpenCode session id. The GUI store's is `serverId\nsessionId`. The turn key is `userMessageID:assistantMessageID`, or `userMessageID:` when no assistant message follows; it is `undefined` when there is no user message. A `ready` suggestion is not consumed by accepting it; only a state transition changes it.

## Prediction prompt

`buildPrompt` returns one app-generated user message. The source session already holds the history and tools, so no transcript is embedded:

```text
This is an app-generated request for a suggested next user message. The user did not write this message.

Your suggestion will appear in the user's empty message composer. They can accept it, edit it, or ignore it; it will not be sent automatically.

Predict this user's next message from the whole conversation. Before choosing a new content question, consider whether they want an operation on material already produced. The object may be the assistant's own answer, a draft, a list, a comparison, or an external artifact. They may want to reuse it in a different form, make it easier to read or copy, obtain more items of the same kind, retry an earlier response after discussing its flaw, or make one precise change. Choose such a move only when the user's purpose, prior reactions, or intended use supports it. Preserve the actual object and requested deliverable; an adjacent explanation or extra content is a different action. If no transformation is supported, choose the strongest grounded question, reply, or continuation. Keep the necessary linked requirements, without inventing observations or a new agenda. Set suggestion to exactly one natural message in the user's voice, one line, at most 240 characters. No alternatives or explanation. Prefer a grounded prediction; use null only if every concrete next move is arbitrary.

Return only one JSON object with no extra keys, in the form {"suggestion": "<message>"} or {"suggestion": null}. Do not call tools.
```

The paragraph text follows Codex's `prompt_suggestion.txt`; the final JSON instruction supplies the output contract that Codex normally enforces through its structured response handling, which `session.generate` does not accept.

## Output parsing

`parsePrediction` applies these strict rules in order, matching Codex's suggestion parser:

| Step | Rule |
| --- | --- |
| 1 | Reject when the raw response exceeds 64 KiB (65536 UTF-8 bytes). |
| 2 | Parse the response as JSON; reject invalid JSON, `null`, non-objects, arrays, missing or extra keys, and objects whose only key is not `suggestion`. |
| 3 | Require `suggestion` to be a string; `null` or any other type produces no suggestion. Trim the string; an empty result produces no suggestion. |
| 4 | Reject more than 240 Unicode code points. |
| 5 | Reject any Unicode control character (`Cc`, including newlines and tabs) or line separator (`U+2028`, `U+2029`). |
| 6 | Return the trimmed text. |

The length check counts code points, not UTF-16 code units, so an emoji counts as one character. Plain text, labels, markdown fences, surrounding prose, and legacy `NO_SUGGESTION` output all produce no suggestion.

## Options

Options are untrusted JSON from the host. `normalizeOptions` returns `{ options, warnings }`; each warning becomes a toast titled `next-prompt` that lasts 10 seconds in both halves.

| Key | Type | Default | Accepted | Invalid behavior |
| --- | --- | --- | --- | --- |
| `acceptKey` | string | `"right"` | Trimmed, non-empty, and not `none` or `false` (case-insensitive). | Warning; default used. |
| `showAcceptKey` | boolean | `true` | Boolean. | Warning; default used. |
| `timeoutMs` | number | `20000` | Finite, 1000–300000; rounded. | Warning; default used. |

The option objects are normalized once at setup. Removed keys such as `model`, `variant`, `context`, `includeToolContext`, `autoSubmit`, and `autoSubmitDelayMs` are ignored.

## Version and security

The current checkout declares `engines.opencode >= 2.6.6` and peer dependencies `@opencode/client`, `@opencode/plugin`, `@opentui/core`, and `@opentui/solid` at `>= 2.6.6`/`>= 0.9.19`. The GUI manifest targets contract 1.22 and requests `server-write`; package GUI plugins are default-deny and require the app's trust prompt for the declared capabilities. GUI plugins load in OpenCode Desktop, OpenCode Web, and Desktop connected to a remote server, isolated per server.

Every prediction calls `session.generate` on the source session. Only a root session is sampled; a child session (`parentID` in the terminal, `parentId` in the GUI) produces no suggestion. The request uses the session's complete history, instructions, tools, model, agent, and variant so its prefix matches the session's next turn. `session.generate` performs one model call without executing tools, writing messages, or emitting execution events; its tokens and cost count toward the source session's totals. The raw response is capped at 64 KiB and parsed by the strict JSON parser above.

The plugin opens no network listener and keeps suggestions only in memory; the opt-in terminal debug log is the only file it writes. The terminal debug log rotates at 1 MB and records session identifiers, lengths, errors, and generate usage (input, output, cache read/write token counts, and cost) rather than message or tool text. The GUI half keeps debug logging off and its fallback sink is the window console.

## Implementation

Prompt builder and parser: [`packages/core/src/conversation.ts`](../packages/core/src/conversation.ts#L20). Options: [`packages/core/src/options.ts`](../packages/core/src/options.ts#L23). Usage summary: [`packages/core/src/usage.ts`](../packages/core/src/usage.ts#L1). Host-specific implementation links are in the [Terminal host protocol](../packages/tui/docs/protocol.md#implementation) and [GUI host protocol](../packages/gui/docs/protocol.md#implementation).
