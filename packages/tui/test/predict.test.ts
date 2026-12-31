import { test, expect } from "bun:test"
import type { OpenCodeClient } from "@opencode/client"
import { setDebugEnabled } from "@opencode-next-prompt/core/debug"
import { createPredictor } from "../src/predict.ts"

setDebugEnabled(false)

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(predicate: () => boolean, timeoutMs = 500): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timed out")
    await sleep(5)
  }
}

function makeClient(options: { hang?: boolean; fail?: boolean } = {}) {
  const generated: any[] = []
  const client = {
    session: {
      generate: options.hang
        ? () => new Promise<{ text: string }>(() => {})
        : async (input: any) => {
            generated.push(input)
            if (options.fail) throw new Error("boom")
            return { text: JSON.stringify({ suggestion: "ok" }) }
          },
    },
  } as unknown as OpenCodeClient
  return { client, generated }
}

test("a prediction calls session.generate on the source session once", async () => {
  const { client, generated } = makeClient()
  const predictor = createPredictor(client, { timeoutMs: 1_000 })

  const result = await predictor.predict({ sessionID: "ses_main", prompt: "prompt" })
  expect(result).toEqual({ ok: true, text: "ok" })
  expect(generated).toEqual([{ sessionID: "ses_main", prompt: "prompt" }])
})

test("a hanging generate resolves after the timeout", async () => {
  const { client } = makeClient({ hang: true })
  const predictor = createPredictor(client, { timeoutMs: 20 })

  const result = await predictor.predict({ sessionID: "ses_main", prompt: "prompt" })
  expect(result.ok).toBe(false)
})

test("dispose aborts an in-flight prediction", async () => {
  let signal: AbortSignal | undefined
  const client = {
    session: {
      generate: async (_input: unknown, options?: { signal?: AbortSignal }) => {
        signal = options?.signal
        return new Promise<{ text: string }>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new Error("aborted")))
        })
      },
    },
  } as unknown as OpenCodeClient
  const predictor = createPredictor(client, { timeoutMs: 200 })

  const pending = predictor.predict({ sessionID: "ses_main", prompt: "prompt" })
  await waitFor(() => signal !== undefined)
  await predictor.dispose()
  const result = await pending

  expect(result.ok).toBe(false)
  expect(signal?.aborted).toBe(true)
})

test("a failure is not retried", async () => {
  const { client, generated } = makeClient({ fail: true })
  const predictor = createPredictor(client, { timeoutMs: 1_000 })

  const result = await predictor.predict({ sessionID: "ses_main", prompt: "prompt" })
  expect(result.ok).toBe(false)
  expect(generated).toHaveLength(1)
})

test("a response over the size limit yields no suggestion", async () => {
  const client = {
    session: {
      generate: async () => ({ text: `${JSON.stringify({ suggestion: "ok" })}${" ".repeat(64 * 1024)}` }),
    },
  } as unknown as OpenCodeClient
  const predictor = createPredictor(client, { timeoutMs: 1_000 })

  const result = await predictor.predict({ sessionID: "ses_main", prompt: "prompt" })
  expect(result).toEqual({ ok: true, text: null })
})
