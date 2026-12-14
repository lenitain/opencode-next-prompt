"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.payload = payload;
exports.createGuiPredictor = createGuiPredictor;
const conversation_ts_1 = require("../conversation.js");
const debug_ts_1 = require("../debug.js");
const errors_ts_1 = require("../errors.js");
const TITLE = "next-prompt-suggestion";
const DENY_ALL_TOOLS = [{ action: "*", resource: "*", effect: "deny" }];
const CLEANUP_TIMEOUT_S = 5;
/** The `data` of a JSON answer, or the body itself when it has none. */
function payload(response) {
    if (!response.ok)
        return undefined;
    const body = response.json;
    if (body !== null && typeof body === "object" && "data" in body)
        return body.data;
    return body;
}
/**
 * Predictions over the desktop's server connection instead of the TUI's SDK
 * client. Each call creates a disposable, tool-denied helper session beneath
 * the active one, generates one reply, and removes the helper again.
 *
 * The app owns request timeouts (`ServerRequestOptions.timeout`), and a
 * request that outlives its deadline may still leave a helper behind when the
 * create response never arrives. A generation counter drops late results.
 */
function createGuiPredictor(server) {
    let generation = 0;
    async function remove(session, helperID) {
        try {
            await server.RequestAsync("DELETE", `/api/session/${server.EncodeUri(helperID)}`, undefined, {
                server: session.serverId,
                directory: session.directory,
                timeout: CLEANUP_TIMEOUT_S,
            });
        }
        catch (error) {
            (0, debug_ts_1.debug)("helper cleanup failed", { sessionID: helperID, error: (0, errors_ts_1.errorMessage)(error) });
        }
    }
    return {
        async predict(input) {
            const run = ++generation;
            const { session, prompt, agent, model, timeoutMs } = input;
            const deadline = Date.now() + timeoutMs;
            const remaining = () => Math.max(1, Math.ceil((deadline - Date.now()) / 1000));
            const request = {
                server: session.serverId,
                directory: session.directory,
                timeout: remaining(),
            };
            let helperID;
            let removed = false;
            const cleanup = async () => {
                if (!helperID || removed)
                    return;
                removed = true;
                await remove(session, helperID);
            };
            try {
                const created = await server.RequestAsync("POST", "/api/session", {
                    parentID: session.id,
                    title: TITLE,
                    ...(agent ? { agent } : {}),
                    ...(model ? { model: { providerID: model.providerID, id: model.id, variant: model.variant } } : {}),
                    permissions: DENY_ALL_TOOLS,
                }, request);
                const info = payload(created);
                if (!info?.id)
                    throw new Error(created.error ?? "helper session was not created");
                helperID = info.id;
                if (run !== generation)
                    return { text: null };
                const generated = await server.RequestAsync("POST", `/api/session/${server.EncodeUri(info.id)}/generate`, { prompt }, { ...request, timeout: remaining() });
                const output = payload(generated);
                if (run !== generation)
                    return { text: null };
                if (!output || typeof output.text !== "string")
                    return { text: null };
                return { text: (0, conversation_ts_1.parsePrediction)(output.text) };
            }
            catch (error) {
                (0, debug_ts_1.debug)("prediction failed", (0, errors_ts_1.errorMessage)(error));
                return { text: null };
            }
            finally {
                await cleanup();
            }
        },
        dispose() {
            generation += 1;
        },
    };
}
