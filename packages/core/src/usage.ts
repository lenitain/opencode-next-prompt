export type PredictionUsage = {
  input?: number
  output?: number
  reasoning?: number
  cacheRead?: number
  cacheWrite?: number
  cost?: number
}

/** Pick the numeric fields worth logging from a `session.generate` result. */
export function predictionUsage(tokens: unknown, cost: unknown): PredictionUsage {
  const usage: PredictionUsage = {}
  const record = isRecord(tokens) ? tokens : undefined
  const cache = record && isRecord(record.cache) ? record.cache : undefined
  setNumber(usage, "input", record?.input)
  setNumber(usage, "output", record?.output)
  setNumber(usage, "reasoning", record?.reasoning)
  setNumber(usage, "cacheRead", cache?.read)
  setNumber(usage, "cacheWrite", cache?.write)
  setNumber(usage, "cost", cost)
  return usage
}

function setNumber(target: PredictionUsage, key: keyof PredictionUsage, value: unknown): void {
  if (typeof value === "number" && Number.isFinite(value)) target[key] = value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}
