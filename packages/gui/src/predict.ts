import { parsePrediction } from "@opencode-next-prompt/core/conversation"
import { debug } from "@opencode-next-prompt/core/debug"
import { errorMessage } from "@opencode-next-prompt/core/errors"
import { predictionUsage } from "@opencode-next-prompt/core/usage"

export type GuiPredictInput = {
  session: Session
  prompt: string
  timeoutMs: number
}

export type GuiPredictResult = { text: string | null }

export type GuiPredictor = {
  predict(input: GuiPredictInput): Promise<GuiPredictResult>
  dispose(): void
}

type UsagePayload = { text?: string; tokens?: unknown; cost?: unknown }

/** The `data` of a JSON answer, or the body itself when it has none. */
export function payload<T>(response: ServerResponse): T | undefined {
  if (!response.ok) return undefined
  const body = response.json
  if (body !== null && typeof body === "object" && "data" in body) return (body as { data: T }).data
  return body as T
}

/** The message of an error response: the server error body first, then the transport error. */
function responseMessage(response: ServerResponse): string {
  const body = response.json as { message?: unknown; data?: { message?: unknown } } | undefined
  if (typeof body?.message === "string") return body.message
  if (typeof body?.data?.message === "string") return body.data.message
  return response.error ?? response.text
}

/**
 * Predictions over the desktop's server connection. Each call posts
 * `/api/session/{id}/generate` to the routed session; `session.generate` keeps
 * the session's complete history, instructions, tools, model, agent, and
 * variant, so the request shares the next turn's cacheable prefix, writes no
 * messages, and performs one model call without a tool loop.
 *
 * The app owns request timeouts (`ServerRequestOptions.timeout`). A generation
 * counter drops late results; there is no client-side abort.
 */
export function createGuiPredictor(server: ServerService): GuiPredictor {
  let generation = 0

  return {
    async predict(input) {
      const run = ++generation
      const { session, prompt, timeoutMs } = input
      const deadline = Date.now() + timeoutMs
      const remaining = (): number => Math.max(1, Math.ceil((deadline - Date.now()) / 1000))
      const request = {
        server: session.serverId,
        directory: session.directory,
        timeout: remaining(),
      }

      try {
        const generated = await server.RequestAsync(
          "POST",
          `/api/session/${server.EncodeUri(session.id)}/generate`,
          { prompt },
          { ...request, timeout: remaining() },
        )
        if (run !== generation) return { text: null }
        if (!generated.ok) {
          debug("prediction failed", responseMessage(generated))
          return { text: null }
        }
        const output = payload<UsagePayload>(generated)
        if (!output || typeof output.text !== "string") return { text: null }
        debug("generate usage", {
          sessionID: session.id,
          usage: predictionUsage(output.tokens, output.cost),
        })
        return { text: parsePrediction(output.text) }
      } catch (error) {
        debug("prediction failed", errorMessage(error))
        return { text: null }
      }
    },

    dispose() {
      generation += 1
    },
  }
}
