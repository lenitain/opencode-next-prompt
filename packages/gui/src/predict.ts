import { parsePrediction } from "@opencode-next-prompt/core/conversation"
import { debug } from "@opencode-next-prompt/core/debug"
import { errorMessage } from "@opencode-next-prompt/core/errors"

const TITLE = "next-prompt-suggestion"
const DENY_ALL_TOOLS = [{ action: "*", resource: "*", effect: "deny" as const }]
const CLEANUP_TIMEOUT_S = 5

export type GuiModelRef = { providerID: string; id: string; variant?: string }

export type GuiPredictInput = {
  session: Session
  prompt: string
  agent?: string
  model?: GuiModelRef
  timeoutMs: number
}

export type GuiPredictResult = { text: string | null }

export type GuiPredictor = {
  predict(input: GuiPredictInput): Promise<GuiPredictResult>
  dispose(): void
}

/** The `data` of a JSON answer, or the body itself when it has none. */
export function payload<T>(response: ServerResponse): T | undefined {
  if (!response.ok) return undefined
  const body = response.json
  if (body !== null && typeof body === "object" && "data" in body) return (body as { data: T }).data
  return body as T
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
export function createGuiPredictor(server: ServerService): GuiPredictor {
  let generation = 0

  async function remove(session: Session, helperID: string): Promise<void> {
    try {
      await server.RequestAsync("DELETE", `/api/session/${server.EncodeUri(helperID)}`, undefined, {
        server: session.serverId,
        directory: session.directory,
        timeout: CLEANUP_TIMEOUT_S,
      })
    } catch (error) {
      debug("helper cleanup failed", { sessionID: helperID, error: errorMessage(error) })
    }
  }

  return {
    async predict(input) {
      const run = ++generation
      const { session, prompt, agent, model, timeoutMs } = input
      const deadline = Date.now() + timeoutMs
      const remaining = (): number => Math.max(1, Math.ceil((deadline - Date.now()) / 1000))
      const request = {
        server: session.serverId,
        directory: session.directory,
        timeout: remaining(),
      }
      let helperID: string | undefined
      let removed = false

      const cleanup = async (): Promise<void> => {
        if (!helperID || removed) return
        removed = true
        await remove(session, helperID)
      }

      try {
        const created = await server.RequestAsync(
          "POST",
          "/api/session",
          {
            parentID: session.id,
            title: TITLE,
            ...(agent ? { agent } : {}),
            ...(model ? { model: { providerID: model.providerID, id: model.id, variant: model.variant } } : {}),
            permissions: DENY_ALL_TOOLS,
          },
          request,
        )
        const info = payload<{ id: string }>(created)
        if (!info?.id) throw new Error(created.error ?? "helper session was not created")
        helperID = info.id
        if (run !== generation) return { text: null }

        const generated = await server.RequestAsync(
          "POST",
          `/api/session/${server.EncodeUri(info.id)}/generate`,
          { prompt },
          { ...request, timeout: remaining() },
        )
        const output = payload<{ text?: string }>(generated)
        if (run !== generation) return { text: null }
        if (!output || typeof output.text !== "string") return { text: null }
        return { text: parsePrediction(output.text) }
      } catch (error) {
        debug("prediction failed", errorMessage(error))
        return { text: null }
      } finally {
        await cleanup()
      }
    },

    dispose() {
      generation += 1
    },
  }
}
