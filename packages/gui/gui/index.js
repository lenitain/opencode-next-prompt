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

// packages/core/src/debug.ts
var sink;
var enabled = false;
function debugEnabled() {
  return enabled;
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

// packages/gui/src/predict.ts
function payload(response) {
  if (!response.ok)
    return;
  const body = response.json;
  if (body !== null && typeof body === "object" && "data" in body)
    return body.data;
  return body;
}
function responseMessage(response) {
  const body = response.json;
  if (typeof body?.message === "string")
    return body.message;
  if (typeof body?.data?.message === "string")
    return body.data.message;
  return response.error ?? response.text;
}
function createGuiPredictor(server) {
  let generation = 0;
  return {
    async predict(input) {
      const run = ++generation;
      const { session, prompt, timeoutMs } = input;
      const deadline = Date.now() + timeoutMs;
      const remaining = () => Math.max(1, Math.ceil((deadline - Date.now()) / 1000));
      const request = {
        server: session.serverId,
        directory: session.directory,
        timeout: remaining()
      };
      try {
        const generated = await server.RequestAsync("POST", `/api/session/${server.EncodeUri(session.id)}/generate`, { prompt }, { ...request, timeout: remaining() });
        if (run !== generation)
          return { text: null };
        if (!generated.ok) {
          debug("prediction failed", responseMessage(generated));
          return { text: null };
        }
        const output = payload(generated);
        if (!output || typeof output.text !== "string")
          return { text: null };
        debug("generate usage", {
          sessionID: session.id,
          usage: predictionUsage(output.tokens, output.cost)
        });
        return { text: parsePrediction(output.text) };
      } catch (error) {
        debug("prediction failed", errorMessage(error));
        return { text: null };
      }
    },
    dispose() {
      generation += 1;
    }
  };
}

// packages/gui/src/controller.ts
var ARROW_KEYS = {
  right: "→",
  arrowright: "→",
  left: "←",
  arrowleft: "←",
  up: "↑",
  arrowup: "↑",
  down: "↓",
  arrowdown: "↓"
};
function displayKey(key) {
  return key.split("+").map((part) => ARROW_KEYS[part.toLowerCase()] ?? part).join("+");
}
function sessionKey(session) {
  return `${session.serverId}
${session.id}`;
}
function statusOf(session) {
  return session.status ?? (session.busy ? "busy" : "idle");
}
function sameServer(left, right) {
  return left === undefined || right === undefined || left === right;
}
function matchesSession(identity, current) {
  return identity.id === current.id && sameServer(identity.serverId, current.serverId);
}
function versionOf(session) {
  return session.messagesVersion ?? session.version;
}
function createGuiController(ctx, options) {
  const sessions = ctx.GetService("Sessions");
  const server = ctx.GetService("Server");
  const composer = ctx.GetService("Composer");
  const commands = ctx.GetService("Commands");
  const i18n = ctx.GetService("I18n");
  const changed = ctx.CreateSignal();
  const store = createSuggestionStore();
  const predictor = createGuiPredictor(server);
  const connections = [];
  let disposed = false;
  let lastStatus;
  let lastChangeVersion;
  let lastGhost;
  const routed = () => sessions.Routed();
  store.subscribe(() => {
    changed.Fire();
    syncGhost();
  });
  function invalidate() {
    predictor.dispose();
    store.discard();
    lastStatus = undefined;
    lastChangeVersion = undefined;
  }
  async function fetchMessages(session) {
    const response = await server.RequestAsync("GET", `/api/session/${server.EncodeUri(session.id)}/message?order=desc&limit=30`, undefined, { server: session.serverId, directory: session.directory, timeout: requestTimeout() });
    const messages = payload(response);
    return Array.isArray(messages) ? [...messages].reverse() : [];
  }
  function requestTimeout() {
    return Math.max(1, Math.min(300, Math.ceil(options.timeoutMs / 1000)));
  }
  function requestPrediction() {
    if (disposed)
      return;
    maybePredict().catch((error) => debug("prediction crashed", errorMessage(error)));
  }
  async function maybePredict() {
    if (disposed)
      return;
    const session = routed();
    if (!session) {
      debug("skip", "no session route");
      return;
    }
    const key = sessionKey(session);
    if (statusOf(session) !== "idle") {
      debug("skip", "session not idle");
      return;
    }
    if (session.parentId) {
      debug("skip", "child session");
      return;
    }
    let messages;
    try {
      messages = await fetchMessages(session);
    } catch (error) {
      debug("message fetch failed", errorMessage(error));
      return;
    }
    if (disposed)
      return;
    const afterMessages = routed();
    if (!afterMessages || sessionKey(afterMessages) !== key)
      return;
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
    const generation = store.beginPredict(key, turnKey);
    if (generation === null) {
      debug("skip", "store busy");
      return;
    }
    try {
      debug("predicting", { sessionID: session.id });
      const result = await predictor.predict({
        session,
        prompt: buildPrompt(),
        timeoutMs: options.timeoutMs
      });
      if (disposed)
        return;
      debug("predict result", { length: result.text?.length ?? 0 });
      store.settle(generation, turnKey, result.text);
    } catch (error) {
      debug("prediction failed", errorMessage(error));
      store.settle(generation, turnKey, null);
    }
  }
  function hint() {
    return displayKey(commands.Keybind(`${ctx.id}.accept`) ?? options.acceptKey);
  }
  function canAccept(session) {
    if (!session)
      return false;
    const current = store.read();
    if (current.kind !== "ready" || current.sessionID !== sessionKey(session))
      return false;
    if (!composer.Active())
      return false;
    if (statusOf(session) !== "idle")
      return false;
    if (session.parentId)
      return false;
    return composer.Text() === "";
  }
  function accept(requireFocus) {
    const session = routed();
    if (!session || !canAccept(session))
      return false;
    if (requireFocus && !composer.Focused())
      return false;
    const current = store.read();
    if (current.kind !== "ready")
      return false;
    debug("accept", { length: current.text.length });
    composer.InsertText(current.text);
    composer.Focus();
    return true;
  }
  function syncGhost() {
    if (disposed)
      return;
    const session = routed();
    const current = store.read();
    const ready = session !== null && current.kind === "ready" && current.sessionID === sessionKey(session) && composer.Active() && statusOf(session) === "idle" && composer.Text() === "";
    const text = ready && current.kind === "ready" ? current.text : undefined;
    const desired = text !== undefined && options.showAcceptKey ? `[${hint()}] ${text}` : text;
    if (desired === lastGhost)
      return;
    lastGhost = desired;
    try {
      if (desired)
        composer.SetGhostText(desired);
      else
        composer.ClearGhostText();
    } catch (error) {
      debug("ghost text failed", errorMessage(error));
    }
  }
  ctx.AddCommand({
    id: "accept",
    title: i18n.T("command.title"),
    description: i18n.T("command.description"),
    section: "prompt",
    bind: options.acceptKey,
    editable: true,
    enabled: () => {
      changed.Version();
      return canAccept(sessions.Routed());
    },
    run: () => accept(true) ? undefined : false
  });
  connections.push(sessions.RoutedChanged.Connect(() => {
    invalidate();
    syncGhost();
  }));
  connections.push(sessions.Changed.Connect((session) => {
    const current = sessions.Routed();
    if (!current || !matchesSession(session, current))
      return;
    const status = statusOf(session);
    const statusChanged = status !== lastStatus;
    const version = versionOf(session);
    const versionChanged = version !== lastChangeVersion;
    lastStatus = status;
    lastChangeVersion = version;
    if (status !== "idle") {
      invalidate();
      return;
    }
    if (statusChanged || versionChanged)
      requestPrediction();
    syncGhost();
  }));
  connections.push(composer.TextChanged.Connect(() => syncGhost()));
  connections.push(composer.FocusChanged.Connect(() => syncGhost()));
  connections.push(server.OnEvent("session.", { server: "*" }).Connect((event) => {
    const session = routed();
    if (!session)
      return;
    if (!matchesSession({ id: event.data?.sessionID, serverId: event.serverId }, session))
      return;
    switch (event.type) {
      case "session.execution.started":
      case "session.compaction.started":
      case "session.revert.staged":
      case "session.revert.committed":
        debug(event.type);
        invalidate();
        syncGhost();
        return;
      case "session.revert.cleared":
      case "session.execution.succeeded":
      case "session.execution.interrupted":
      case "session.execution.failed":
      case "session.compaction.ended":
      case "session.idle":
        debug(event.type);
        requestPrediction();
        return;
      case "session.status": {
        const type = event.data?.status?.type;
        debug("session.status", type);
        if (type === "busy") {
          invalidate();
          syncGhost();
        } else if (type === "idle") {
          requestPrediction();
        }
        return;
      }
      case "session.deleted":
        invalidate();
        syncGhost();
        return;
    }
  }));
  ctx.Disposing.Connect(() => dispose());
  function dispose() {
    if (disposed)
      return;
    disposed = true;
    for (const connection of connections)
      connection.Disconnect();
    connections.length = 0;
    predictor.dispose();
    store.discard();
    lastGhost = undefined;
    try {
      composer.ClearGhostText();
    } catch (error) {
      debug("ghost text cleanup failed", errorMessage(error));
    }
  }
  return {
    state: () => store.read(),
    canAccept,
    accept,
    dispose
  };
}

// packages/gui/src/index.ts
var plugin = require("@opencode/plugin");
module.exports = plugin.defineWindow((ctx) => {
  const { options, warnings } = normalizeOptions(ctx.options);
  const toast = ctx.GetService("Toast");
  for (const warning of warnings) {
    toast.Show({ title: "next-prompt", description: warning, variant: "default", duration: 1e4 });
  }
  createGuiController(ctx, options);
});
