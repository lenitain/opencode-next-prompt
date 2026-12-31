# Install and operate

This guide owns installation and operation. Architecture and host interfaces are outside its scope; see [Design](DESIGN.md), the shared [Prediction protocol](PROTOCOL.md), and the package host protocols ([Terminal](../packages/tui/docs/protocol.md), [GUI](../packages/gui/docs/protocol.md)).

These instructions describe `0.2.0`, which ships two packages: `opencode-next-prompt-tui` for the terminal and `opencode-next-prompt-gui` for OpenCode Desktop and Web.

## Requirements

- OpenCode 2.6.6 or later for both packages. The packages declare this floor in `engines.opencode` and their peer dependency ranges. OpenCode 2.6.6 is required for the GUI half to load on Web and from remote servers.
- The Rune desktop with the Psychoscript GUI contract 1.22 or later for the GUI half. The Electron desktop is not supported.
- Bun 1.5.0 when building from a checkout. Published installs use the prebuilt output; the checkout ships `packages/tui/dist/` and `packages/gui/gui/`.

## Install from npm

### Terminal package

```sh
opencode plugin add opencode-next-prompt-tui
```

The package exports only `./tui`, so the command installs it and adds it to `~/.config/opencode/cli.json`. The terminal half stays active when the CLI connects to a remote server.

### Desktop and Web package

```sh
opencode plugin add opencode-next-prompt-gui
```

The package exports only `./gui-experimental`, so the command installs it and adds it to the global `~/.config/opencode/opencode.json(c)`. OpenCode Desktop and Web load the GUI half from the connected server; remote servers are supported. Package GUI plugins are default-deny and ask for the declared `server-write` capability before they run.

### Both packages

```sh
opencode plugin add opencode-next-prompt-tui
opencode plugin add opencode-next-prompt-gui
```

Restart OpenCode after installing, or use the desktop **Reload** action when only the GUI half changed. Each package entry has its own options, so configure both entries when both halves should share the same settings.

To configure by hand, add each package to its own file. Terminal, in `~/.config/opencode/cli.json`:

```json
{
  "plugins": ["opencode-next-prompt-tui"]
}
```

Desktop and Web, in `~/.config/opencode/opencode.json(c)`:

```jsonc
{
  "plugins": ["opencode-next-prompt-gui"]
}
```

Keep the terminal package out of `opencode.json(c)`: the server does not list TUI-only packages. Keep the GUI package out of `cli.json`: the terminal does not load GUI parts.

### Upgrade from the single package

`opencode-next-prompt` 0.4.1 and earlier shipped both halves in one package. That package is superseded by the two packages above.

| Old setup | New package | Configuration file |
| --- | --- | --- |
| Terminal | `opencode-next-prompt-tui` | `~/.config/opencode/cli.json` |
| Desktop and Web | `opencode-next-prompt-gui` | global `~/.config/opencode/opencode.json(c)` |
| Both | both packages | both files |

1. Remove the old entry with `opencode plugin remove opencode-next-prompt`, or delete it from `opencode.json(c)` or `cli.json`.
2. Install `opencode-next-prompt-tui` for the terminal and/or `opencode-next-prompt-gui` for Desktop and Web.
3. Copy any custom `options` to each new package entry you use. Each host reads options from its own package entry, so configure both entries when both halves should share the same settings.
4. Restart OpenCode.

## Configure

Options go under the object form of the package entry. The same shape works in `cli.json` for `opencode-next-prompt-tui` and in `opencode.json(c)` for `opencode-next-prompt-gui`:

```jsonc
{
  "plugins": [
    {
      "package": "opencode-next-prompt-tui",
      "options": {
        "acceptKey": "right",
        "showAcceptKey": true,
        "timeoutMs": 20000
      }
    }
  ]
}
```

For the GUI half, use `"package": "opencode-next-prompt-gui"` in `opencode.json(c)`. Each package entry has its own options.

`acceptKey`, `showAcceptKey`, and `timeoutMs` have defaults. Invalid option types and ranges fall back to the default and produce a warning toast. The option table and validation rules are in [Protocol](PROTOCOL.md#options); the user-facing effects are in [User guide](SPEC.md#configuration).

Keys from older versions (`model`, `variant`, `context`, `includeToolContext`, `autoSubmit`, `autoSubmitDelayMs`) are ignored; predictions always use the session's own model, variant, and complete history, and only root sessions are sampled.

## Desktop and Web loading

OpenCode Desktop lists package plugins under **Settings > Extensions > Plugins** for the selected server. The first run asks for trust and shows the requested `server-write` capability; accept it to load the plugin. The plugin's switch turns off only its GUI half, and **Reload** loads it again after a failure. Remove the package from `opencode.json(c)` or prefix the entry with `-` to turn off the whole plugin.

The GUI half loads in the native Desktop app, in the browser Web build served by OpenCode, and against remote `opencode serve` instances. Discovery, secrets, and live reloads are scoped to the active server; switches between servers keep each server's plugin records separate. The plugin must be configured in the global `opencode.json(c)` of the machine running the app or in the active local project's `opencode.json(c)` for that server.

## Verify

For the terminal, send a message and wait for the assistant reply. When the session returns to idle, the prompt placeholder shows `[→]` followed by the prediction. Press the accept key (right arrow by default) with an empty prompt to accept it.

For OpenCode Desktop or Web, open a session on the connected server, wait for a reply, and check for inline ghost text in the composer. If the plugin is missing from **Settings > Extensions > Plugins**, confirm `opencode-next-prompt-gui` is in the connected server's `opencode.json(c)` and that OpenCode is 2.6.6 or later. If it is listed but inactive, approve its trust prompt or use **Reload**. On Web, approve the trust prompt in the Web UI.

For diagnostics:

```sh
NEXT_PROMPT_DEBUG=1 opencode
```

The terminal writes to `$TMPDIR/opencode-next-prompt.log`, rotates at 1 MB to `.log.1`, and accepts `NEXT_PROMPT_DEBUG_FILE` as an override. The GUI half keeps debug logging off and has no environment toggle. Logs contain session identifiers, lengths, error messages, and generate usage; they do not contain message or tool text.

## Upgrade

```sh
opencode plugin update opencode-next-prompt-tui
opencode plugin update opencode-next-prompt-gui
```

`opencode plugin add opencode-next-prompt-tui@latest` and `opencode plugin add opencode-next-prompt-gui@latest` install the latest versions explicitly. A package entry that names a range or a branch follows that range; a bare name stays on the installed version until `plugin update`. Restart OpenCode, or use the desktop **Reload** action, after an upgrade. The GUI manifest's version is injected from `packages/gui/package.json` at build time, so the GUI half updates with the package.

To build a checkout:

```sh
bun install
bun run check:language
bun run check:docs
bun run check
bun run format:check
bun run test
bun run compile
bun run smoke
bun run check:packages
```

`bun run compile` builds `packages/tui/dist/` with `tools/build.ts` and `packages/gui/gui/` with `tools/build-gui.ts`. Both output folders are committed so a Git install works without a build step; CI rebuilds them and fails when the committed output differs. `bun run check:docs` verifies Markdown links and anchors; `bun run check:packages` verifies each npm tarball carries only its own half.

## Uninstall

```sh
opencode plugin remove opencode-next-prompt-tui
opencode plugin remove opencode-next-prompt-gui
```

For a manual install, remove the package entries from `cli.json` and `opencode.json(c)`. Deleting the debug log is optional:

```sh
rm -f "${TMPDIR:-/tmp}/opencode-next-prompt.log" "${TMPDIR:-/tmp}/opencode-next-prompt.log.1"
```

The desktop plugin switch only hides the GUI half; removing the config entry uninstalls the package.

## Troubleshooting

### Terminal

| Symptom | Check |
| --- | --- |
| No suggestion in the terminal | `opencode-next-prompt-tui` must be in `cli.json` or a discovered local plugin directory, and the session must be an idle root session, with no permission or form dialog and no queued message. Child/subagent sessions are skipped. The latest user message must have an assistant reply. The model must return valid `{"suggestion": string \| null}` JSON within the size limit; malformed output, a timeout, or a failure leaves the turn without a suggestion by design. |
| Terminal package reported as failed or missing | A TUI-only package cannot be loaded from `opencode.json(c)`. Remove the old `opencode-next-prompt` entry or the new TUI entry from `opencode.json(c)` and put `opencode-next-prompt-tui` in `cli.json`. |
| Suggestion disappears while typing | Expected. Typing, dialog focus, and shell mode hide it; clear the prompt, close the dialog, or leave shell mode to show it again. |
| Accept key moves the cursor instead of filling the prompt | The command is enabled only while the prompt is empty, focused, in normal keymap mode, and not in shell mode. A non-empty prompt keeps the key's normal behavior. |

### Desktop and Web

| Symptom | Check |
| --- | --- |
| No ghost text in Desktop or Web | `opencode-next-prompt-gui` must be in the connected server's global or active local project `opencode.json(c)`, the plugin must be trusted and enabled for that server, the composer must be active and empty, and the routed session must be an idle root session. Child/subagent sessions are skipped. OpenCode must be 2.6.6 or later. |

## Next

The user-facing behavior is in [User guide](SPEC.md). The state machine, failure mapping, and design boundaries are in [Design](DESIGN.md). Build and release workflow is in [Contributing](CONTRIBUTING.md).
