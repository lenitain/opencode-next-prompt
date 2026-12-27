import type { OpenCodeClient } from "@opencode/client"
import { debug } from "@opencode-next-prompt/core/debug"
import { parsePrediction } from "@opencode-next-prompt/core/conversation"
import { errorMessage } from "@opencode-next-prompt/core/errors"
import { predictionUsage } from "@opencode-next-prompt/core/usage"

export type PredictOptions = {
  timeoutMs: number
}

export type PredictResult = { ok: true; text: string | null } | { ok: false }

export type PredictRequest = {
  sessionID: string
  prompt: string
}

export type Predictor = {
  predict(request: PredictRequest): Promise<PredictResult>
  dispose(): Promise<void>
}

/**
 * One prediction is one `session.generate` call on the source session:
 *
 * - The request carries the session's complete history, instructions, tools,
 *   model, agent, and variant, keeping its prefix identical to the next turn so
 *   the provider can reuse the prompt cache.
 * - `session.generate` writes no messages, emits no execution events, and
 *   performs one model call without executing tools.
 * - The call is raced against `timeoutMs`; the timeout aborts the controller.
 *
 * A run id drops results from an older request, and `dispose()` increments it
 * before aborting. There is no retry: a suggestion that misses the decision
 * point is worthless.
 */
export function createPredictor(client: OpenCodeClient, options: PredictOptions): Predictor {
  let activeAbort: AbortController | undefined
  let runID = 0

  return {
    async predict({ sessionID, prompt }) {
      const run = ++runID
      const controller = new AbortController()
      activeAbort = controller
      let timer: ReturnType<typeof setTimeout> | undefined

      type Outcome = { kind: "text"; text: string } | { kind: "timeout" }

      const timeout = new Promise<Outcome>((resolve) => {
        timer = setTimeout(() => {
          controller.abort()
          debug("prediction timed out")
          resolve({ kind: "timeout" })
        }, options.timeoutMs)
      })

      const generate = (async (): Promise<Outcome> => {
        const result = await client.session.generate({ sessionID, prompt }, { signal: controller.signal })
        debug("generate usage", { sessionID, usage: predictionUsage(result.tokens, result.cost) })
        return { kind: "text", text: result.text }
      })()

      try {
        const outcome = await Promise.race<Outcome>([generate, timeout])
        if (outcome.kind === "timeout") return { ok: false }
        if (run !== runID) return { ok: false }
        return { ok: true, text: parsePrediction(outcome.text) }
      } catch (error) {
        if (run !== runID) return { ok: false }
        debug("prediction failed", errorMessage(error))
        return { ok: false }
      } finally {
        if (timer !== undefined) clearTimeout(timer)
        if (activeAbort === controller) activeAbort = undefined
      }
    },

    async dispose() {
      runID += 1
      activeAbort?.abort()
      activeAbort = undefined
    },
  }
}
