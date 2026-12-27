// packages/tui/src/debug-node.ts
import { appendFileSync, renameSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// packages/core/src/debug.ts
var sink;
function setDebugSink(next) {
  sink = next;
}
function debugEnabled() {
  const globalFlag = globalThis.NEXT_PROMPT_DEBUG;
  if (globalFlag)
    return true;
  if (typeof process === "undefined")
    return false;
  return Boolean(process.env?.NEXT_PROMPT_DEBUG);
}
function stringify(extra) {
  if (extra === undefined)
    return "";
  if (typeof extra === "string")
    return extra;
  try {
    return JSON.stringify(extra);
  } catch {
    return String(extra);
  }
}
function debug(message, extra) {
  if (!debugEnabled())
    return;
  const detail = stringify(extra);
  const line = `${new Date().toISOString()} ${message}${detail ? ` ${detail}` : ""}
`;
  try {
    if (sink) {
      sink(line);
      return;
    }
    console.debug(`[opencode-next-prompt] ${line.trimEnd()}`);
  } catch {}
}

// packages/tui/src/debug-node.ts
var DEBUG_LOG_FILE = join(tmpdir(), "opencode-next-prompt.log");
var MAX_DEBUG_LOG_BYTES = 1e6;
var logFile;
function targetFile() {
  return logFile ?? process.env.NEXT_PROMPT_DEBUG_FILE ?? DEBUG_LOG_FILE;
}
function rotateIfNeeded(file) {
  try {
    if (statSync(file).size > MAX_DEBUG_LOG_BYTES)
      renameSync(file, `${file}.1`);
  } catch {}
}
setDebugSink((line) => {
  const file = targetFile();
  try {
    rotateIfNeeded(file);
    appendFileSync(file, line);
  } catch {}
});

// packages/tui/src/index.ts
import { Plugin } from "@opencode/plugin/tui";

// packages/core/src/state.ts
function createSuggestionStore() {
  let generation = 0;
  let state = { kind: "idle" };
  const listeners = new Set;
  const set = (next) => {
    state = next;
    for (const listener of [...listeners])
      listener(state);
  };
  return {
    read() {
      return state;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    beginPredict(sessionID, turnKey) {
      if (state.kind !== "idle")
        return null;
      generation += 1;
      set({ kind: "predicting", sessionID, turnKey, generation });
      return generation;
    },
    settle(generation, turnKey, text) {
      if (state.kind !== "predicting" || state.generation !== generation || state.turnKey !== turnKey)
        return;
      set(text ? { kind: "ready", sessionID: state.sessionID, turnKey, text, generation } : { kind: "failed", sessionID: state.sessionID, turnKey, generation });
    },
    discard() {
      generation += 1;
      set({ kind: "idle" });
    }
  };
}

// packages/core/src/conversation.ts
var THINK_TAG = /<\/?think>[\s\S]*?<\/think>\s*/g;
var ANSI_ESCAPE = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001b\\)|[@-_])/g;
var CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
var MAX_PREDICTION_CHARS = 240;
var MAX_RESPONSE_BYTES = 64 * 1024;
var INVALID_OUTPUT_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
var INSTRUCTION = `This is an app-generated request for a suggested next user message. The user did not write this message.

Your suggestion will appear in the user's empty message composer. They can accept it, edit it, or ignore it; it will not be sent automatically.

Predict this user's next message from the whole conversation. Before choosing a new content question, consider whether they want an operation on material already produced. The object may be the assistant's own answer, a draft, a list, a comparison, or an external artifact. They may want to reuse it in a different form, make it easier to read or copy, obtain more items of the same kind, retry an earlier response after discussing its flaw, or make one precise change. Choose such a move only when the user's purpose, prior reactions, or intended use supports it. Preserve the actual object and requested deliverable; an adjacent explanation or extra content is a different action. If no transformation is supported, choose the strongest grounded question, reply, or continuation. Keep the necessary linked requirements, without inventing observations or a new agenda. Set suggestion to exactly one natural message in the user's voice, one line, at most ${MAX_PREDICTION_CHARS} characters. No alternatives or explanation. Prefer a grounded prediction; use null only if every concrete next move is arbitrary.

Return only one JSON object with no extra keys, in the form {"suggestion": "<message>"} or {"suggestion": null}. Do not call tools.`;
function buildPrompt() {
  return INSTRUCTION;
}
function lastTurnKey(messages) {
  let lastAssistantID;
  for (let index = messages.length - 1;index >= 0; index -= 1) {
    const message = messages[index];
    if (!message)
      continue;
    if (message.type === "assistant") {
      lastAssistantID ??= message.id;
      continue;
    }
    if (message.type === "user")
      return `${message.id}:${lastAssistantID ?? ""}`;
  }
  return;
}
function latestTurnHasReply(messages) {
  let lastUserIndex = -1;
  for (let index = messages.length - 1;index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.type === "user" && cleanText(message.text).trim()) {
      lastUserIndex = index;
      break;
    }
  }
  if (lastUserIndex === -1)
    return false;
  for (let index = messages.length - 1;index > lastUserIndex; index -= 1) {
    const message = messages[index];
    if (message?.type === "assistant" && assistantText(message).trim())
      return true;
  }
  return false;
}
function parsePrediction(raw) {
  if (utf8ByteLength(raw) > MAX_RESPONSE_BYTES)
    return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
    return null;
  const keys = Object.keys(parsed);
  if (keys.length !== 1 || keys[0] !== "suggestion")
    return null;
  const suggestion = parsed.suggestion;
  if (typeof suggestion !== "string")
    return null;
  const text = suggestion.trim();
  if (text.length === 0)
    return null;
  if (Array.from(text).length > MAX_PREDICTION_CHARS)
    return null;
  if (INVALID_OUTPUT_CHARS.test(text))
    return null;
  return text;
}
function utf8ByteLength(text) {
  let bytes = 0;
  for (let index = 0;index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 128)
      bytes += 1;
    else if (code < 2048)
      bytes += 2;
    else if (code >= 55296 && code <= 56319) {
      const next = text.charCodeAt(index + 1);
      if (next >= 56320 && next <= 57343) {
        bytes += 4;
        index += 1;
      } else
        bytes += 3;
    } else
      bytes += 3;
  }
  return bytes;
}
function assistantText(message) {
  return message.content.map((part) => part.type === "text" ? cleanText(part.text) : "").filter((text) => text.trim() !== "").join(`

`);
}
function cleanText(text) {
  return text.replace(THINK_TAG, "").replace(ANSI_ESCAPE, "").replace(CONTROL_CHARS, "");
}

// packages/core/src/errors.ts
function errorMessage(error) {
  if (error instanceof Error)
    return error.message;
  if (typeof error === "string")
    return error;
  if (error && typeof error === "object") {
    const candidate = error.message;
    if (typeof candidate === "string")
      return candidate;
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }
  return String(error);
}

// packages/core/src/usage.ts
function predictionUsage(tokens, cost) {
  const usage = {};
  const record = isRecord(tokens) ? tokens : undefined;
  const cache = record && isRecord(record.cache) ? record.cache : undefined;
  setNumber(usage, "input", record?.input);
  setNumber(usage, "output", record?.output);
  setNumber(usage, "reasoning", record?.reasoning);
  setNumber(usage, "cacheRead", cache?.read);
  setNumber(usage, "cacheWrite", cache?.write);
  setNumber(usage, "cost", cost);
  return usage;
}
function setNumber(target, key, value) {
  if (typeof value === "number" && Number.isFinite(value))
    target[key] = value;
}
function isRecord(value) {
  return typeof value === "object" && value !== null;
}

// packages/tui/src/predict.ts
function createPredictor(client, options) {
  let activeAbort;
  let runID = 0;
  return {
    async predict({ sessionID, prompt }) {
      const run = ++runID;
      const controller = new AbortController;
      activeAbort = controller;
      let timer;
      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          debug("prediction timed out");
          resolve({ kind: "timeout" });
        }, options.timeoutMs);
      });
      const generate = (async () => {
        const result = await client.session.generate({ sessionID, prompt }, { signal: controller.signal });
        debug("generate usage", { sessionID, usage: predictionUsage(result.tokens, result.cost) });
        return { kind: "text", text: result.text };
      })();
      try {
        const outcome = await Promise.race([generate, timeout]);
        if (outcome.kind === "timeout")
          return { ok: false };
        if (run !== runID)
          return { ok: false };
        return { ok: true, text: parsePrediction(outcome.text) };
      } catch (error) {
        if (run !== runID)
          return { ok: false };
        debug("prediction failed", errorMessage(error));
        return { ok: false };
      } finally {
        if (timer !== undefined)
          clearTimeout(timer);
        if (activeAbort === controller)
          activeAbort = undefined;
      }
    },
    async dispose() {
      runID += 1;
      activeAbort?.abort();
      activeAbort = undefined;
    }
  };
}

// packages/tui/src/editor.ts
function asPromptTextarea(editor) {
  if (!editor || typeof editor !== "object")
    return null;
  const candidate = editor;
  if (candidate.isDestroyed)
    return null;
  if (typeof candidate.plainText !== "string")
    return null;
  if (typeof candidate.insertText !== "function")
    return null;
  if (typeof candidate.gotoBufferEnd !== "function")
    return null;
  if (typeof candidate.invalidateIntrinsicSize !== "function")
    return null;
  if ("maxLength" in candidate)
    return null;
  return candidate;
}

// packages/tui/src/ui.ts
var ARROW_KEYS = {
  right: "→",
  left: "←",
  up: "↑",
  down: "↓"
};
function createPromptMode(context, sessionID) {
  let footer;
  const dispose = context.ui.slot({
    append: "prompt.footer",
    render: (input) => {
      footer = input;
      return null;
    }
  });
  return {
    isShell() {
      return footer !== undefined && footer.sessionID === sessionID() && footer.mode === "shell";
    },
    dispose
  };
}
function displayKey(key) {
  return ARROW_KEYS[key] ?? key;
}
function createPlaceholderController(options) {
  const { context, store, sessionID, acceptKey, showAcceptKey, promptMode, blocker } = options;
  const marker = showAcceptKey ? ` [${displayKey(acceptKey)}] ` : "";
  let savedPlaceholder;
  let written;
  const isOurs = (value) => written !== undefined && value === written;
  const restore = (editor) => {
    if (!editor || !isOurs(editor.placeholder))
      return;
    editor.placeholder = savedPlaceholder ?? null;
    savedPlaceholder = undefined;
    written = undefined;
  };
  const apply = () => {
    const editor = asPromptTextarea(context.renderer.currentFocusedEditor);
    const current = store.read();
    const session = sessionID();
    debug("apply", {
      kind: current.kind,
      want: current.kind === "ready" ? current.sessionID : undefined,
      have: session,
      editor: editor !== null
    });
    if (!editor)
      return;
    if (current.kind !== "ready" || current.sessionID !== session) {
      restore(editor);
      return;
    }
    if (promptMode.isShell()) {
      restore(editor);
      return;
    }
    if (context.keymap.mode.current() !== "base") {
      restore(editor);
      return;
    }
    if (blocker(current.sessionID)) {
      restore(editor);
      return;
    }
    if (!isOurs(editor.placeholder)) {
      savedPlaceholder = typeof editor.placeholder === "string" ? editor.placeholder : null;
    }
    const desired = marker + current.text;
    if (editor.placeholder !== desired)
      editor.placeholder = desired;
    written = desired;
  };
  const onFrame = () => {
    if (store.read().kind === "ready")
      apply();
  };
  let unsubscribe = null;
  return {
    apply,
    start() {
      unsubscribe = store.subscribe(apply);
      context.renderer.on("focused_editor", apply);
      context.renderer.on("frame", onFrame);
    },
    dispose() {
      unsubscribe?.();
      unsubscribe = null;
      context.renderer.off("focused_editor", apply);
      context.renderer.off("frame", onFrame);
      const editor = asPromptTextarea(context.renderer.currentFocusedEditor);
      if (editor && isOurs(editor.placeholder))
        editor.placeholder = savedPlaceholder ?? null;
      savedPlaceholder = undefined;
      written = undefined;
    }
  };
}

// packages/core/src/options.ts
var DEFAULT_OPTIONS = {
  acceptKey: "right",
  showAcceptKey: true,
  timeoutMs: 20000
};
var MIN_TIMEOUT_MS = 1000;
var MAX_TIMEOUT_MS = 300000;
var INVALID_KEYS = new Set(["", "none", "false"]);
function normalizeOptions(raw) {
  const source = raw !== null && typeof raw === "object" ? raw : {};
  const warnings = [];
  let acceptKey = DEFAULT_OPTIONS.acceptKey;
  if (source.acceptKey !== undefined) {
    const value = typeof source.acceptKey === "string" ? source.acceptKey.trim() : "";
    if (value && !INVALID_KEYS.has(value.toLowerCase()))
      acceptKey = value;
    else
      warnings.push(`acceptKey must be a key name (got ${describe(source.acceptKey)}); using "${acceptKey}"`);
  }
  let showAcceptKey = DEFAULT_OPTIONS.showAcceptKey;
  if (source.showAcceptKey !== undefined) {
    if (typeof source.showAcceptKey === "boolean")
      showAcceptKey = source.showAcceptKey;
    else
      warnings.push(`showAcceptKey must be a boolean (got ${describe(source.showAcceptKey)}); using ${showAcceptKey}`);
  }
  let timeoutMs = DEFAULT_OPTIONS.timeoutMs;
  if (source.timeoutMs !== undefined) {
    const value = source.timeoutMs;
    if (typeof value === "number" && Number.isFinite(value) && value >= MIN_TIMEOUT_MS && value <= MAX_TIMEOUT_MS) {
      timeoutMs = Math.round(value);
    } else {
      warnings.push(`timeoutMs must be a number between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS} (got ${describe(value)}); using ${timeoutMs}`);
    }
  }
  return {
    options: {
      acceptKey,
      showAcceptKey,
      timeoutMs
    },
    warnings
  };
}
function describe(value) {
  if (value === undefined)
    return "undefined";
  if (value === null)
    return "null";
  if (typeof value === "string")
    return JSON.stringify(value);
  return String(value);
}

// packages/tui/src/index.ts
var opencodeNextPrompt = Plugin.define({
  id: "opencode-next-prompt",
  setup(context) {
    const { options, warnings } = normalizeOptions(context.options);
    for (const warning of warnings) {
      context.ui.toast.show({ variant: "warning", title: "next-prompt", message: warning, duration: 1e4 });
    }
    const store = createSuggestionStore();
    let disposed = false;
    let activeSessionID = currentSessionID();
    const promptMode = createPromptMode(context, () => currentSessionID());
    const placeholder = createPlaceholderController({
      context,
      store,
      sessionID: () => currentSessionID(),
      acceptKey: options.acceptKey,
      showAcceptKey: options.showAcceptKey,
      promptMode,
      blocker: decisionPoint
    });
    const predictor = createPredictor(context.client, { timeoutMs: options.timeoutMs });
    function currentSessionID() {
      const route = context.ui.router.current();
      if (route.type !== "session")
        return;
      if (context.ui.tabs.enabled()) {
        const active = context.ui.tabs.list().find((tab) => tab.active);
        if (active)
          return active.sessionID;
      }
      return route.sessionID;
    }
    function focusedPrompt() {
      return asPromptTextarea(context.renderer.currentFocusedEditor);
    }
    function decisionPoint(sessionID) {
      if (context.data.session.status(sessionID) !== "idle")
        return "session not idle";
      const session = context.data.session.get(sessionID);
      if (session?.parentID)
        return "child session";
      const members = [...new Set([sessionID, ...context.data.session.family(sessionID)])];
      if (members.some((id) => (context.data.session.permission.list(id)?.length ?? 0) > 0))
        return "permission pending";
      const location = session?.location ?? context.location;
      if ((context.data.session.form.list("global", location)?.length ?? 0) > 0)
        return "form pending";
      if (members.some((id) => (context.data.session.form.list(id)?.length ?? 0) > 0))
        return "form pending";
      if (context.data.session.pending.list(sessionID).length > 0)
        return "message queued";
      return;
    }
    function requestPrediction() {
      if (disposed)
        return;
      maybePredict().catch((error) => debug("prediction crashed", errorMessage(error)));
    }
    function syncActiveSession() {
      const current = currentSessionID();
      if (current !== activeSessionID) {
        activeSessionID = current;
        invalidate();
      }
      return current;
    }
    function invalidate() {
      store.discard();
      predictor.dispose();
    }
    async function maybePredict() {
      if (disposed)
        return;
      const sessionID = syncActiveSession();
      if (!sessionID) {
        debug("skip", "no session route");
        return;
      }
      const blocker = decisionPoint(sessionID);
      if (blocker) {
        debug("skip", blocker);
        return;
      }
      const messages = context.data.session.message.list(sessionID);
      const turnKey = lastTurnKey(messages);
      if (!turnKey) {
        debug("skip", "no user message");
        return;
      }
      const current = store.read();
      if (current.kind !== "idle") {
        if (current.turnKey === turnKey) {
          debug("skip", "turn already settled");
          return;
        }
        invalidate();
      }
      if (!latestTurnHasReply(messages)) {
        debug("skip", "no assistant reply");
        return;
      }
      const generation = store.beginPredict(sessionID, turnKey);
      if (generation === null) {
        debug("skip", "store busy");
        return;
      }
      try {
        debug("predicting", { sessionID });
        const result = await predictor.predict({ sessionID, prompt: buildPrompt() });
        debug("predict result", { ok: result.ok, length: result.ok ? result.text?.length ?? 0 : -1 });
        store.settle(generation, turnKey, result.ok ? result.text : null);
      } catch (error) {
        debug("prediction failed", errorMessage(error));
        store.settle(generation, turnKey, null);
      }
    }
    function suggestionToAccept() {
      const current = store.read();
      if (current.kind !== "ready" || current.sessionID !== currentSessionID())
        return;
      if (context.keymap.mode.current() !== "base")
        return;
      const blocker = decisionPoint(current.sessionID);
      if (blocker) {
        debug("accept skipped", blocker);
        return;
      }
      if (promptMode.isShell()) {
        debug("accept skipped", "shell mode");
        return;
      }
      const editor = focusedPrompt();
      if (editor?.plainText === "")
        return { editor, text: current.text };
    }
    function accept() {
      const suggestion = suggestionToAccept();
      if (!suggestion)
        return false;
      const { editor, text } = suggestion;
      debug("accept key", { length: text.length });
      editor.insertText(text);
      setTimeout(() => {
        if (disposed || editor.isDestroyed)
          return;
        editor.invalidateIntrinsicSize();
        editor.gotoBufferEnd();
        context.renderer.requestRender();
      }, 0);
    }
    const acceptLayer = () => ({
      priority: 1000,
      commands: [
        {
          id: "opencode-next-prompt.accept",
          title: "Accept next-prompt suggestion",
          group: "next-prompt",
          enabled: () => suggestionToAccept() !== undefined,
          bind: options.acceptKey,
          run: accept
        }
      ]
    });
    placeholder.start();
    const disposeSlot = context.ui.slot({
      append: "app",
      render: () => {
        context.keymap.layer(acceptLayer);
        debug("keymap layer registered");
        return null;
      }
    });
    const unsubscribers = [];
    const watchIdle = (type) => {
      unsubscribers.push(context.data.on(type, (event) => {
        const current = syncActiveSession();
        if (!current || event.data.sessionID !== current)
          return;
        debug(type);
        requestPrediction();
      }));
    };
    unsubscribers.push(context.data.on("session.status", (event) => {
      if (event.data.sessionID !== syncActiveSession())
        return;
      const type = event.data.status.type;
      debug("session.status event", { type });
      if (type === "busy")
        invalidate();
      else if (type === "idle")
        requestPrediction();
    }));
    unsubscribers.push(context.data.on("session.execution.started", (event) => {
      if (event.data.sessionID !== syncActiveSession())
        return;
      debug("execution started");
      invalidate();
    }));
    for (const type of [
      "session.execution.succeeded",
      "session.execution.interrupted",
      "session.execution.failed",
      "session.compaction.ended"
    ]) {
      watchIdle(type);
    }
    watchIdle("session.idle");
    for (const type of ["session.revert.staged", "session.revert.committed"]) {
      unsubscribers.push(context.data.on(type, (event) => {
        if (event.data.sessionID === syncActiveSession())
          invalidate();
      }));
    }
    unsubscribers.push(context.data.on("session.revert.cleared", (event) => {
      if (event.data.sessionID !== syncActiveSession())
        return;
      requestPrediction();
    }));
    unsubscribers.push(context.data.on("session.compaction.started", (event) => {
      if (event.data.sessionID === syncActiveSession())
        invalidate();
    }));
    unsubscribers.push(context.data.on("session.deleted", (event) => {
      if (event.data.sessionID === currentSessionID() || event.data.sessionID === activeSessionID)
        invalidate();
    }));
    unsubscribers.push(context.data.on("tui.session.select", () => {
      activeSessionID = currentSessionID();
      invalidate();
    }));
    return () => {
      disposed = true;
      for (const off of unsubscribers)
        off();
      placeholder.dispose();
      promptMode.dispose();
      disposeSlot();
      store.discard();
      predictor.dispose();
    };
  }
});
var index_default = opencodeNextPrompt;
export {
  index_default as default
};
