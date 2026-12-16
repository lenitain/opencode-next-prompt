"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createGuiController = createGuiController;
const conversation_ts_1 = require("../conversation.js");
const debug_ts_1 = require("../debug.js");
const errors_ts_1 = require("../errors.js");
const model_ts_1 = require("../model.js");
const state_ts_1 = require("../state.js");
const predict_ts_1 = require("./predict.js");
const ARROW_KEYS = {
    right: "→",
    arrowright: "→",
    left: "←",
    arrowleft: "←",
    up: "↑",
    arrowup: "↑",
    down: "↓",
    arrowdown: "↓",
};
function displayKey(key) {
    return key
        .split("+")
        .map((part) => ARROW_KEYS[part.toLowerCase()] ?? part)
        .join("+");
}
function sessionKey(session) {
    return `${session.serverId}\n${session.id}`;
}
function statusOf(session) {
    return session.status ?? (session.busy ? "busy" : "idle");
}
/**
 * The desktop half of the suggestion state machine. It watches the routed
 * session through the app's `Sessions` service, predicts one turn in a
 * disposable helper session over `Server.RequestAsync`, and renders the
 * suggestion as inline composer ghost text. The accept command fills the
 * active composer, leaving the suggestion ready.
 */
function createGuiController(ctx, options) {
    const sessions = ctx.GetService("Sessions");
    const server = ctx.GetService("Server");
    const composer = ctx.GetService("Composer");
    const toast = ctx.GetService("Toast");
    const commands = ctx.GetService("Commands");
    const i18n = ctx.GetService("I18n");
    const changed = ctx.CreateSignal();
    const store = (0, state_ts_1.createSuggestionStore)();
    const predictor = (0, predict_ts_1.createGuiPredictor)(server);
    const connections = [];
    let disposed = false;
    let lastStatus;
    let lastMessagesVersion;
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
        lastMessagesVersion = undefined;
    }
    async function fetchMessages(session) {
        const response = await server.RequestAsync("GET", `/api/session/${server.EncodeUri(session.id)}/message?order=desc&limit=30`, undefined, { server: session.serverId, directory: session.directory, timeout: requestTimeout() });
        const messages = (0, predict_ts_1.payload)(response);
        return Array.isArray(messages) ? [...messages].reverse() : [];
    }
    async function fetchAgents(session) {
        const response = await server.RequestAsync("GET", "/api/agent", undefined, {
            server: session.serverId,
            directory: session.directory,
            timeout: requestTimeout(),
        });
        const agents = (0, predict_ts_1.payload)(response);
        return Array.isArray(agents) ? agents : [];
    }
    async function fetchModels(session) {
        const response = await server.RequestAsync("GET", "/api/model", undefined, {
            server: session.serverId,
            directory: session.directory,
            timeout: requestTimeout(),
        });
        const models = (0, predict_ts_1.payload)(response);
        return Array.isArray(models) ? models : [];
    }
    function requestTimeout() {
        return Math.max(1, Math.min(300, Math.ceil(options.timeoutMs / 1000)));
    }
    function requestPrediction() {
        if (disposed)
            return;
        void maybePredict().catch((error) => (0, debug_ts_1.debug)("prediction crashed", (0, errors_ts_1.errorMessage)(error)));
    }
    async function maybePredict() {
        if (disposed)
            return;
        const session = routed();
        if (!session) {
            (0, debug_ts_1.debug)("skip", "no session route");
            return;
        }
        const key = sessionKey(session);
        if (statusOf(session) !== "idle") {
            (0, debug_ts_1.debug)("skip", "session not idle");
            return;
        }
        let messages;
        try {
            messages = await fetchMessages(session);
        }
        catch (error) {
            (0, debug_ts_1.debug)("message fetch failed", (0, errors_ts_1.errorMessage)(error));
            return;
        }
        if (disposed)
            return;
        const afterMessages = routed();
        if (!afterMessages || sessionKey(afterMessages) !== key)
            return;
        const turnKey = (0, conversation_ts_1.lastTurnKey)(messages);
        if (!turnKey) {
            (0, debug_ts_1.debug)("skip", "no user message");
            return;
        }
        const current = store.read();
        if (current.kind !== "idle") {
            if (current.turnKey === turnKey) {
                (0, debug_ts_1.debug)("skip", "turn already settled");
                return;
            }
            invalidate();
        }
        const conversation = (0, conversation_ts_1.collectConversation)(messages, options.includeToolContext);
        if (conversation.turns.at(-1)?.role !== "assistant") {
            (0, debug_ts_1.debug)("skip", "no assistant reply");
            return;
        }
        const [agents, available] = await Promise.all([
            fetchAgents(session).catch((error) => {
                (0, debug_ts_1.debug)("agent fetch failed", (0, errors_ts_1.errorMessage)(error));
                return [];
            }),
            fetchModels(session).catch((error) => {
                (0, debug_ts_1.debug)("model fetch failed", (0, errors_ts_1.errorMessage)(error));
                return [];
            }),
        ]);
        const afterAgents = routed();
        if (disposed || !afterAgents || sessionKey(afterAgents) !== key)
            return;
        const providers = [
            ...new Map(available.map((model) => [model.providerID, { id: model.providerID }])).values(),
        ];
        const catalog = {
            location: {
                model: { list: () => (available.length > 0 ? available : undefined) },
                provider: { list: () => (providers.length > 0 ? providers : undefined) },
                agent: { list: () => agents },
            },
        };
        const resolution = (0, model_ts_1.resolvePredictionModel)({
            spec: options.model,
            variant: options.variant,
            sessionModel: session.providerId && session.modelId
                ? { providerID: session.providerId, id: session.modelId, variant: session.variant }
                : undefined,
            data: catalog,
            location: { directory: session.directory },
        });
        if (resolution.issue) {
            toast.Show({ title: "next-prompt", description: resolution.issue, variant: "error", duration: 8_000 });
            return;
        }
        if (resolution.warning) {
            toast.Show({ title: "next-prompt", description: resolution.warning, variant: "default", duration: 8_000 });
        }
        const agent = agents.find((item) => model_ts_1.NEXT_PROMPT_AGENT_IDS.includes(item.id))?.id;
        const generation = store.beginPredict(key, turnKey);
        if (generation === null) {
            (0, debug_ts_1.debug)("skip", "store busy");
            return;
        }
        try {
            (0, debug_ts_1.debug)("predicting", { sessionID: session.id, model: resolution.model, agent });
            const result = await predictor.predict({
                session,
                prompt: (0, conversation_ts_1.buildPrompt)(conversation),
                ...(agent ? { agent } : {}),
                ...(resolution.model ? { model: resolution.model } : {}),
                timeoutMs: options.timeoutMs,
            });
            if (disposed)
                return;
            store.settle(generation, turnKey, result.text);
        }
        catch (error) {
            (0, debug_ts_1.debug)("prediction failed", (0, errors_ts_1.errorMessage)(error));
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
        (0, debug_ts_1.debug)("accept", { length: current.text.length });
        composer.InsertText(current.text);
        composer.Focus();
        // The suggestion stays ready: clearing the composer shows it again.
        return true;
    }
    function syncGhost() {
        if (disposed)
            return;
        const session = routed();
        const current = store.read();
        const ready = session !== null &&
            current.kind === "ready" &&
            current.sessionID === sessionKey(session) &&
            composer.Active() &&
            statusOf(session) === "idle" &&
            composer.Text() === "";
        const text = ready && current.kind === "ready" ? current.text : undefined;
        const desired = text !== undefined && options.showAcceptKey ? `${hint()} ${text}` : text;
        if (desired === lastGhost)
            return;
        lastGhost = desired;
        try {
            if (desired)
                composer.SetGhostText(desired);
            else
                composer.ClearGhostText();
        }
        catch (error) {
            (0, debug_ts_1.debug)("ghost text failed", (0, errors_ts_1.errorMessage)(error));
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
        run: () => (accept(true) ? undefined : false),
    });
    connections.push(sessions.RoutedChanged.Connect(() => {
        invalidate();
        syncGhost();
    }));
    connections.push(sessions.Changed.Connect((session) => {
        const current = sessions.Routed();
        if (!current || session.id !== current.id || session.serverId !== current.serverId)
            return;
        const status = statusOf(session);
        const statusChanged = status !== lastStatus;
        const messagesChanged = session.messagesVersion !== lastMessagesVersion;
        lastStatus = status;
        lastMessagesVersion = session.messagesVersion;
        if (status !== "idle") {
            invalidate();
            return;
        }
        if (statusChanged || messagesChanged)
            requestPrediction();
        syncGhost();
    }));
    connections.push(composer.TextChanged.Connect(() => syncGhost()));
    connections.push(composer.FocusChanged.Connect(() => syncGhost()));
    connections.push(server.OnEvent("session.", { server: "*" }).Connect((event) => {
        const session = routed();
        if (!session)
            return;
        if (event.serverId !== session.serverId)
            return;
        const id = event.data?.sessionID;
        if (id !== session.id)
            return;
        switch (event.type) {
            case "session.execution.started":
            case "session.compaction.started":
            case "session.revert.staged":
            case "session.revert.committed":
                (0, debug_ts_1.debug)(event.type);
                invalidate();
                syncGhost();
                return;
            case "session.revert.cleared":
            case "session.execution.succeeded":
            case "session.execution.interrupted":
            case "session.execution.failed":
            case "session.compaction.ended":
            case "session.idle":
                (0, debug_ts_1.debug)(event.type);
                requestPrediction();
                return;
            case "session.status": {
                const type = event.data?.status?.type;
                (0, debug_ts_1.debug)("session.status", type);
                if (type === "busy") {
                    invalidate();
                    syncGhost();
                }
                else if (type === "idle") {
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
        }
        catch (error) {
            (0, debug_ts_1.debug)("ghost text cleanup failed", (0, errors_ts_1.errorMessage)(error));
        }
    }
    return {
        state: () => store.read(),
        canAccept,
        accept,
        dispose,
    };
}
