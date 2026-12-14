# Install and operate

This guide owns installation and operation. Architecture and host field schemas are outside its scope; see [Design](DESIGN.md) and [Protocol](PROTOCOL.md).

These instructions describe the current checkout. The published `0.3.2` npm package is terminal-only and supports OpenCode 2.1.4 or later; the desktop steps below apply to the unreleased desktop half in this checkout.

## Requirements

- OpenCode 2.5.1 or later for the terminal half. The package declares this floor in `engines.opencode` and its peer dependencies.
- The Rune desktop with the Psychoscript GUI contract 1.21 or later for the desktop half. The Electron desktop is not supported.
- Bun 1.4.5 when building from a checkout. Published installs use the prebuilt output; the current checkout ships both `dist/` and `gui/`.

The desktop app loads a package's GUI half from the server it runs. The plugin therefore needs a global `opencode.json(c)` entry on the machine running the app; it has no separate desktop installer. A remote server does not provide its package GUI half to the local app, and the browser (web) build loads built-in GUI plugins only.

## Install from npm

```sh
opencode plugin add opencode-next-prompt
```

The command installs the package and adds it to the global `opencode.json(c)`. The package exports both `./tui` and `./gui-experimental`, so one entry covers both halves. Start the terminal, or open the desktop app, after the command; if the plugin does not appear, restart OpenCode.

To configure by hand, add the package to the `plugins` array in `~/.config/opencode/opencode.json(c)` (or the equivalent global config directory):

```jsonc
{
  "plugins": ["opencode-next-prompt"]
}
```

For the terminal half alone, list it in `~/.config/opencode/cli.json` instead. That entry stays active when the terminal connects to a remote server and does not ask the desktop app to load the GUI half:

```json
{
  "plugins": ["opencode-next-prompt"]
}
```

Use one location for a given scope. An entry in `opencode.json(c)` is the normal install for both halves; `cli.json` is the terminal-only alternative.

## Configure

Options go under the object form of the plugin entry. The same object works in `opencode.json(c)` and `cli.json`:

```jsonc
{
  "plugins": [
    {
      "package": "opencode-next-prompt",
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

`acceptKey`, `timeoutMs`, `includeToolContext`, `autoSubmit`, and `autoSubmitDelayMs` have defaults; `model` and `variant` are optional. Invalid option types and ranges fall back to the default and produce a warning toast; a model or variant that fails validation during a prediction produces an error toast. The option table and validation rules are in [Protocol](PROTOCOL.md#options); the user-facing effects are in [User guide](SPEC.md#configuration).

To choose a prediction model without repeating the option, configure an agent in the same config:

```jsonc
{
  "agents": {
    "next-prompt": {
      "model": "my-provider/fast-model",
      "hidden": true
    }
  }
}
```

The model chain is `model` option, `next-prompt` agent, `title` agent, then the session model. A non-free model is required for OpenCode Zen; see [Limits](SPEC.md#limits).

## Desktop loading

OpenCode Desktop lists package plugins under **Settings > Extensions > Plugins** when the app's own server is selected. The first run asks for trust and shows the requested `server-write` capability; accept it to load the plugin. The plugin's switch turns off only its desktop UI, and **Reload** loads it again after a failure. Remove the package from `opencode.json(c)` or prefix the entry with `-` to turn off the whole plugin.

The desktop half uses the app's routed session, composer, and server connection. It does not load from a remote server's package set, and the web build does not load package GUI plugins. The terminal half is unaffected by either limitation.

`autoSubmit` is not supported in the desktop app; enabling it shows the toast `autoSubmit is only available in the terminal UI.` and leaves the option inactive.

## Verify

For the terminal, send a message and wait for the assistant reply. When the session returns to idle, the prompt placeholder shows `[→]` followed by the prediction. Press the accept key (right arrow by default) with an empty prompt to accept it.

For the desktop app, open a session on the app's own server, wait for a reply, and check for inline ghost text in the composer. If the plugin is missing from **Settings > Extensions > Plugins**, confirm the entry is in the global config and that the app is not connected to a remote server. If it is listed but inactive, approve its trust prompt or use **Reload**.

For diagnostics:

```sh
NEXT_PROMPT_DEBUG=1 opencode
```

The terminal writes to `$TMPDIR/opencode-next-prompt.log`, rotates at 1 MB to `.log.1`, and accepts `NEXT_PROMPT_DEBUG_FILE` as an override. The desktop half writes to the window console. Logs contain session and model identifiers, lengths, and error messages; they do not contain transcript text.

## Upgrade

```sh
opencode plugin update opencode-next-prompt
```

`opencode plugin add opencode-next-prompt@latest` installs the latest version explicitly. A package entry that names a range or a branch follows that range; a bare name stays on the installed version until `plugin update`. Restart OpenCode, or use the desktop **Reload** action, after an upgrade. The desktop manifest's version is injected from `package.json` at build time, so the GUI half updates with the package.

To build a checkout:

```sh
bun install
bun run check
bun run format:check
bun run test
bun run compile
bun run smoke
```

`bun run compile` rebuilds `dist/` with `tools/build.ts` and `gui/` with `tools/build-gui.ts`. Both output folders are committed so a Git install works without a build step; CI rebuilds them and fails when the committed output differs. `bun run sync:gui-types` refreshes the vendored Psychoscript declarations from an OpenCode checkout.

## Uninstall

```sh
opencode plugin remove opencode-next-prompt
```

For a manual install, remove the package entry from `opencode.json(c)` or `cli.json`. Deleting the debug log is optional:

```sh
rm -f "${TMPDIR:-/tmp}/opencode-next-prompt.log" "${TMPDIR:-/tmp}/opencode-next-prompt.log.1"
```

The desktop plugin switch only hides the GUI half; removing the config entry uninstalls both halves.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| No suggestion in the terminal | The session must be idle, with no permission or form dialog and no queued message. The latest user message must have an assistant reply. A model error toast means the configured model is invalid. A timeout or failure leaves the turn without a suggestion by design. |
| Suggestion disappears while typing | Expected. Typing, dialog focus, and shell mode hide it; clear the prompt, close the dialog, or leave shell mode to show it again. |
| Accept key moves the cursor instead of filling the prompt | The command is enabled only while the prompt is empty, focused, in normal keymap mode, and not in shell mode. A non-empty prompt keeps the key's normal behavior. |
| `autoSubmit` never submits | Any keypress or paste cancels the timer for that suggestion. The prompt must be focused and empty when the timer fires, and `autoSubmit` is terminal-only. |
| No ghost text in the desktop app | The plugin must be in the global `opencode.json(c)`, the app must use its own server, and the plugin must be trusted and enabled. The composer must be active and empty, and the session idle. Remote servers and the web build do not load the package GUI half. |
| `model config error` toast | Fix the provider, model id, or variant. The toast lists available providers, models, or variants when the catalog supplies them. A bare model id must be unique across providers or resolve through the session provider. |
| Free Zen model produces no suggestion | The Zen free-tier gateway rejects the prediction request; configure a non-free prediction model. See [Limits](SPEC.md#limits). |
| Desktop shows the `autoSubmit` warning | Expected: the desktop composer API has no submit action. Use the terminal half for `autoSubmit`. |

## Next

The user-facing behavior is in [User guide](SPEC.md). The state machine, failure mapping, and design boundaries are in [Design](DESIGN.md). Build and release workflow is in [Contributing](CONTRIBUTING.md).
