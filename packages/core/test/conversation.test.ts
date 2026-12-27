import { test, expect } from "bun:test"
import type { SessionMessageInfo } from "@opencode/client"
import { buildPrompt, lastTurnKey, latestTurnHasReply, parsePrediction } from "../src/conversation.ts"

function user(id: string, text: string): SessionMessageInfo {
  return { id, type: "user", text, time: { created: 0 } } as unknown as SessionMessageInfo
}

function assistant(id: string, content: unknown[]): SessionMessageInfo {
  return { id, type: "assistant", content, time: { created: 0 } } as unknown as SessionMessageInfo
}

function text(id: string, value: string) {
  return assistant(id, [{ type: "text", text: value }])
}

function suggestion(value: unknown): string {
  return JSON.stringify({ suggestion: value })
}

test("buildPrompt requests the Codex JSON contract without a transcript", () => {
  const prompt = buildPrompt()
  expect(prompt).toContain("This is an app-generated request for a suggested next user message.")
  expect(prompt).toContain("it will not be sent automatically")
  expect(prompt).toContain("Before choosing a new content question")
  expect(prompt).toContain("at most 240 characters")
  expect(prompt).toContain("Return only one JSON object with no extra keys")
  expect(prompt).toContain('{"suggestion": "<message>"}')
  expect(prompt).toContain("Do not call tools.")
  expect(prompt).not.toContain("<transcript>")
  expect(prompt).not.toContain("NO_SUGGESTION")
})

test("lastTurnKey changes with the assistant reply and with a new user message", () => {
  expect(lastTurnKey([user("u1", "hi"), text("a1", "hello")])).toBe("u1:a1")
  expect(lastTurnKey([user("u1", "hi"), text("a1", "hello"), text("a2", "again")])).toBe("u1:a2")
  expect(lastTurnKey([user("u1", "hi"), text("a1", "hello"), user("u2", "next")])).toBe("u2:")
  expect(lastTurnKey([text("a1", "orphan")])).toBeUndefined()
})

test("latestTurnHasReply requires a user message with an assistant text reply after it", () => {
  expect(latestTurnHasReply([user("u1", "hi"), text("a1", "hello")])).toBe(true)
  expect(
    latestTurnHasReply([user("u1", "hi"), text("a1", "hello"), user("u2", "next"), text("a2", "second reply")]),
  ).toBe(true)
  expect(latestTurnHasReply([user("u1", "hi")])).toBe(false)
  expect(latestTurnHasReply([user("u1", "hi"), user("u2", "next")])).toBe(false)
  expect(latestTurnHasReply([text("a1", "orphan reply")])).toBe(false)
  expect(latestTurnHasReply([user("u1", "hi"), text("a1", "   ")])).toBe(false)
  expect(latestTurnHasReply([user("u1", "hi"), assistant("a1", [{ type: "reasoning", text: "hidden" }])])).toBe(false)
  expect(latestTurnHasReply([user("u1", "   "), text("a1", "reply")])).toBe(false)
})

test("parsePrediction requires one bounded single-line JSON suggestion", () => {
  for (const response of [
    "null",
    "{}",
    suggestion(null),
    suggestion(3),
    suggestion(""),
    suggestion("   "),
    suggestion("a\nb"),
    JSON.stringify({ suggestion: "ok", extra: true }),
    JSON.stringify({ other: "ok" }),
    suggestion(["ok"]),
    "Suggestion: run the tests",
    "NO_SUGGESTION",
    `<think>reasoning</think>\n${suggestion("real answer")}`,
    `\`\`\`json\n${suggestion("ok")}\n\`\`\``,
    "",
  ]) {
    expect(parsePrediction(response)).toBeNull()
  }
  expect(parsePrediction(suggestion("Add a regression test"))).toBe("Add a regression test")
  expect(parsePrediction(JSON.stringify({ suggestion: "  Add a regression test  " }))).toBe("Add a regression test")
})

test("parsePrediction counts code points and rejects control characters or line separators", () => {
  const exact = "é".repeat(240)
  expect(parsePrediction(suggestion(exact))).toBe(exact)
  expect(parsePrediction(suggestion("é".repeat(241)))).toBeNull()
  expect(parsePrediction(suggestion("😀".repeat(240)))).toBe("😀".repeat(240))
  expect(parsePrediction(suggestion("😀".repeat(241)))).toBeNull()
  for (const bad of ["a\u0007b", "a\u0000b", "a\u007fb", "a\u0085b", "a\u2028b", "a\u2029b"]) {
    expect(parsePrediction(suggestion(bad))).toBeNull()
  }
})

test("parsePrediction rejects a response over 64 KiB", () => {
  const valid = suggestion("ok")
  const padding = " ".repeat(64 * 1024 - valid.length)
  expect(parsePrediction(valid + padding)).toBe("ok")
  expect(parsePrediction(valid + padding + " ")).toBeNull()
})
