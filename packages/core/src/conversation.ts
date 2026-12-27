import type { SessionMessageInfo } from "@opencode/client"

const THINK_TAG = /<\/?think>[\s\S]*?<\/think>\s*/g
const ANSI_ESCAPE = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001b\\)|[@-_])/g
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g

const MAX_PREDICTION_CHARS = 240
const MAX_RESPONSE_BYTES = 64 * 1024
const INVALID_OUTPUT_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/

const INSTRUCTION = `This is an app-generated request for a suggested next user message. The user did not write this message.

Your suggestion will appear in the user's empty message composer. They can accept it, edit it, or ignore it; it will not be sent automatically.

Predict this user's next message from the whole conversation. Before choosing a new content question, consider whether they want an operation on material already produced. The object may be the assistant's own answer, a draft, a list, a comparison, or an external artifact. They may want to reuse it in a different form, make it easier to read or copy, obtain more items of the same kind, retry an earlier response after discussing its flaw, or make one precise change. Choose such a move only when the user's purpose, prior reactions, or intended use supports it. Preserve the actual object and requested deliverable; an adjacent explanation or extra content is a different action. If no transformation is supported, choose the strongest grounded question, reply, or continuation. Keep the necessary linked requirements, without inventing observations or a new agenda. Set suggestion to exactly one natural message in the user's voice, one line, at most ${MAX_PREDICTION_CHARS} characters. No alternatives or explanation. Prefer a grounded prediction; use null only if every concrete next move is arbitrary.

Return only one JSON object with no extra keys, in the form {"suggestion": "<message>"} or {"suggestion": null}. Do not call tools.`

/** The instruction appended to the source session to request one prediction. */
export function buildPrompt(): string {
  return INSTRUCTION
}

/** The identity of the latest exchange: last user message plus the reply after it. */
export function lastTurnKey(messages: readonly SessionMessageInfo[]): string | undefined {
  let lastAssistantID: string | undefined
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (!message) continue
    if (message.type === "assistant") {
      lastAssistantID ??= message.id
      continue
    }
    if (message.type === "user") return `${message.id}:${lastAssistantID ?? ""}`
  }
  return undefined
}

/** Whether the latest user message with text has a non-empty assistant reply after it. */
export function latestTurnHasReply(messages: readonly SessionMessageInfo[]): boolean {
  let lastUserIndex = -1
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message?.type === "user" && cleanText(message.text).trim()) {
      lastUserIndex = index
      break
    }
  }
  if (lastUserIndex === -1) return false
  for (let index = messages.length - 1; index > lastUserIndex; index -= 1) {
    const message = messages[index]
    if (message?.type === "assistant" && assistantText(message).trim()) return true
  }
  return false
}

/**
 * Strict parser for the model's JSON answer. It mirrors Codex's suggestion
 * contract: one object with only `suggestion`, a trimmed non-empty string of
 * at most 240 code points, no control characters or Unicode line separators,
 * and a response of at most 64 KiB.
 */
export function parsePrediction(raw: string): string | null {
  if (utf8ByteLength(raw) > MAX_RESPONSE_BYTES) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null

  const keys = Object.keys(parsed)
  if (keys.length !== 1 || keys[0] !== "suggestion") return null
  const suggestion = (parsed as { suggestion?: unknown }).suggestion
  if (typeof suggestion !== "string") return null

  const text = suggestion.trim()
  if (text.length === 0) return null
  if (Array.from(text).length > MAX_PREDICTION_CHARS) return null
  if (INVALID_OUTPUT_CHARS.test(text)) return null
  return text
}

function utf8ByteLength(text: string): number {
  let bytes = 0
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        index += 1
      } else bytes += 3
    } else bytes += 3
  }
  return bytes
}

function assistantText(message: Extract<SessionMessageInfo, { type: "assistant" }>): string {
  return message.content
    .map((part) => (part.type === "text" ? cleanText(part.text) : ""))
    .filter((text) => text.trim() !== "")
    .join("\n\n")
}

function cleanText(text: string): string {
  return text.replace(THINK_TAG, "").replace(ANSI_ESCAPE, "").replace(CONTROL_CHARS, "")
}
