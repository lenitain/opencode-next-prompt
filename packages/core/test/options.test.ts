import { test, expect } from "bun:test"
import { DEFAULT_OPTIONS, normalizeOptions } from "../src/options.ts"

test("normalizeOptions returns defaults for empty input", () => {
  const { options, warnings } = normalizeOptions({})
  expect(options).toEqual(DEFAULT_OPTIONS)
  expect(warnings).toEqual([])
})

test("normalizeOptions trims strings and accepts valid values", () => {
  const { options, warnings } = normalizeOptions({
    acceptKey: " ctrl+n ",
    showAcceptKey: false,
    timeoutMs: 5_000,
  })
  expect(options).toEqual({
    acceptKey: "ctrl+n",
    showAcceptKey: false,
    timeoutMs: 5_000,
  })
  expect(warnings).toEqual([])
})

test("normalizeOptions rejects values that would break setup", () => {
  const { options, warnings } = normalizeOptions({
    acceptKey: null,
    showAcceptKey: "no",
    timeoutMs: 0,
  })
  expect(options).toEqual(DEFAULT_OPTIONS)
  expect(warnings).toHaveLength(3)
  expect(warnings.join("\n")).toContain("acceptKey")
  expect(warnings.join("\n")).toContain("showAcceptKey must be a boolean")
  expect(warnings.join("\n")).toContain("timeoutMs")
})

test("normalizeOptions rejects non-key accept values", () => {
  const { options, warnings } = normalizeOptions({ acceptKey: "none" })
  expect(options.acceptKey).toBe("right")
  expect(warnings).toHaveLength(1)
})

test("removed prediction options are ignored", () => {
  const { options, warnings } = normalizeOptions({
    model: "acme/fast",
    variant: "low",
    context: "recent",
    includeToolContext: true,
    autoSubmit: true,
    autoSubmitDelayMs: 1_000,
  })
  expect(options).toEqual(DEFAULT_OPTIONS)
  expect(warnings).toEqual([])
})
