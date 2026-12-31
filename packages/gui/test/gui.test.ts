import { afterEach, expect, test } from "bun:test"
import type { SessionMessageInfo } from "@opencode/client"
import { createGuiController, type GuiController } from "../src/controller.ts"
import { DEFAULT_OPTIONS, type Options } from "@opencode-next-prompt/core/options"

const SUGGESTION = "run the tests to confirm the fix"
const RESPONSE = JSON.stringify({ suggestion: SUGGESTION })
const sessionID = "ses_gui"
const serverID = "sidecar"

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(predicate: () => boolean, timeoutMs = 1_500): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timed out")
    await sleep(5)
  }
}

type Handler<Args extends unknown[]> = (...args: Args) => void

function signal<Args extends unknown[] = []>() {
  let version = 0
  const handlers = new Set<Handler<Args>>()
  return {
    Connect(handler: Handler<Args>) {
      handlers.add(handler)
      return {
        Connected: true,
        Disconnect() {
          handlers.delete(handler)
        },
      }
    },
    Once(handler: Handler<Args>) {
      const wrapped: Handler<Args> = (...args) => {
        handlers.delete(wrapped)
        handler(...args)
      }
      handlers.add(wrapped)
      return { Connected: true, Disconnect: () => handlers.delete(wrapped) }
    },
    Wait() {
      return new Promise<unknown>((resolve) => {
        const wrapped: Handler<Args> = (...args) => {
          handlers.delete(wrapped)
          resolve(args.length <= 1 ? args[0] : args)
        }
        handlers.add(wrapped)
      })
    },
    Fire(...args: Args) {
      version += 1
      for (const handler of [...handlers]) handler(...args)
    },
    Version() {
      return version
    },
  }
}

function createFixture(
  input: {
    messages?: SessionMessageInfo[]
    generate?: (call: { path: string; body?: unknown }) => ServerResponse | Promise<ServerResponse>
  } = {},
) {
  const routedChanged = signal<[Session | undefined]>()
  const changed = signal<[Session]>()
  const events = signal<[ServerEvent]>()
  const disposing = signal<[DisposeReason]>()
  const textChanged = signal<[string]>()
  const focusChanged = signal<[boolean]>()
  const calls: Array<{ method: string; path: string; body?: unknown; options?: ServerRequestOptions }> = []
  let command: CommandSpec | undefined

  let session = {
    id: sessionID,
    serverId: serverID,
    directory: "/tmp/gui",
    title: "GUI",
    busy: false,
    version: 1,
    messagesVersion: 1,
    cost: 0,
    status: "idle",
    providerId: "acme",
    modelId: "fast",
  } as unknown as Session

  let text = ""
  let focused = false
  let ghost: string | undefined

  const messages =
    input.messages ??
    ([
      {
        id: "msg_a1",
        type: "assistant",
        content: [{ type: "text", text: "Fixed it: the timezone check was reversed." }],
      },
      { id: "msg_u1", type: "user", text: "Fix the login issue" },
    ] as unknown as SessionMessageInfo[])

  const composer = {
    Active: () => true,
    Text: () => text,
    SetText(value: string) {
      text = value
      textChanged.Fire(value)
    },
    InsertText(value: string) {
      text += value
      textChanged.Fire(text)
    },
    Focus() {
      focused = true
      focusChanged.Fire(true)
    },
    Focused: () => focused,
    SetGhostText(value?: string) {
      ghost = value
    },
    ClearGhostText() {
      ghost = undefined
    },
    TextChanged: textChanged,
    FocusChanged: focusChanged,
  }

  const sessions = {
    Routed: () => session,
    Get: (id: string) => (id === session.id ? session : null),
    List: () => [session],
    Open: () => [],
    Changed: changed,
    RoutedChanged: routedChanged,
  }

  const server = {
    RequestAsync: async (
      method: string,
      path: string,
      body?: unknown,
      options?: ServerRequestOptions,
    ): Promise<ServerResponse> => {
      calls.push({ method, path, body, options })
      if (method === "GET" && path.includes("/message")) {
        return { ok: true, status: 200, json: { data: messages, cursor: {} }, text: "" }
      }
      if (method === "POST" && path.endsWith("/generate")) {
        if (input.generate) return input.generate({ path, body })
        return { ok: true, status: 200, json: { data: { text: RESPONSE } }, text: "" }
      }
      return { ok: false, status: 500, json: undefined, text: "unexpected request" }
    },
    EncodeUri: (value: string) => encodeURIComponent(value),
    OnEvent: () => events,
  }

  const services: Record<string, unknown> = {
    Sessions: sessions,
    Server: server,
    Composer: composer,
    Commands: { Keybind: () => "right", Run: () => true },
    I18n: { T: (key: string) => key },
  }

  const ctx = {
    id: "opencode-next-prompt",
    options: {},
    CreateSignal: () => signal(),
    GetService: (name: string) => services[name],
    AddCommand: (spec: CommandSpec) => {
      command = spec
      return { Withdraw() {}, Refresh() {} }
    },
    Disposing: disposing,
  } as unknown as WindowContext

  return {
    ctx,
    composer,
    sessions,
    server,
    calls,
    events,
    routedChanged,
    changed,
    disposing,
    command: () => command,
    ghost: () => ghost,
    text: () => text,
    setText: (value: string) => composer.SetText(value),
    setFocused: (value: boolean) => {
      focused = value
      focusChanged.Fire(value)
    },
    setSession: (next: Session) => {
      session = next
    },
    session: () => session,
    setRouted: (next: Session | undefined) => {
      session = next as Session
      routedChanged.Fire(next)
    },
    fireChanged: (next: Session = session) => changed.Fire(next),
    fireEvent: (type: string, data: unknown, fromServerId = serverID) =>
      events.Fire({ type, data, serverId: fromServerId, directory: "/tmp/gui" } as ServerEvent),
  }
}

let controller: GuiController | undefined

afterEach(() => {
  controller?.dispose()
  controller = undefined
})

function start(fixture: ReturnType<typeof createFixture>, options: Partial<Options> = {}) {
  controller = createGuiController(fixture.ctx, { ...DEFAULT_OPTIONS, ...options })
  return controller
}

test("a ready suggestion becomes composer ghost text and accepts into the composer", async () => {
  const fixture = createFixture()
  const controller = start(fixture)
  fixture.fireChanged()

  await waitFor(() => controller.state().kind === "ready")
  expect(controller.state()).toMatchObject({ kind: "ready", sessionID: `${serverID}\n${sessionID}`, text: SUGGESTION })
  expect(fixture.ghost()).toBe(`[→] ${SUGGESTION}`)
  const enabled = fixture.command()?.enabled
  expect(typeof enabled === "function" ? enabled() : enabled).toBe(true)

  expect(controller.accept(false)).toBe(true)
  expect(fixture.text()).toBe(SUGGESTION)
  expect(fixture.composer.Focused()).toBe(true)
  expect(fixture.ghost()).toBeUndefined()

  // The suggestion stays ready: clearing the composer shows it again.
  fixture.setText("")
  expect(fixture.ghost()).toBe(`[→] ${SUGGESTION}`)
  expect(controller.state().kind).toBe("ready")
})

test("showAcceptKey false shows the ghost text without the key", async () => {
  const fixture = createFixture()
  const controller = start(fixture, { showAcceptKey: false })
  fixture.fireChanged()

  await waitFor(() => controller.state().kind === "ready")
  expect(fixture.ghost()).toBe(SUGGESTION)

  expect(controller.accept(false)).toBe(true)
  expect(fixture.text()).toBe(SUGGESTION)
  expect(fixture.ghost()).toBeUndefined()
})

test("the prediction generates on the source session without creating a child session", async () => {
  const fixture = createFixture()
  const controller = start(fixture)
  fixture.fireChanged()
  await waitFor(() => controller.state().kind === "ready")

  expect(fixture.calls.some((call) => call.method === "POST" && call.path === "/api/session")).toBe(false)
  expect(fixture.calls.some((call) => call.method === "DELETE")).toBe(false)
  expect(
    fixture.calls.some((call) => call.method === "GET" && (call.path === "/api/agent" || call.path === "/api/model")),
  ).toBe(false)
  const generate = fixture.calls.filter((call) => call.method === "POST" && call.path.endsWith("/generate"))
  expect(generate).toHaveLength(1)
  expect(generate[0]?.path).toBe(`/api/session/${sessionID}/generate`)
  const prompt = (generate[0]?.body as { prompt?: string }).prompt ?? ""
  expect(prompt).toContain("app-generated request for a suggested next user message")
  expect(prompt).toContain("Before choosing a new content question")
  expect(prompt).toContain("at most 240 characters")
  expect(prompt).toContain("Return only one JSON object with no extra keys")
  expect(prompt).not.toContain("<transcript>")
  expect(prompt).not.toContain("Fixed it")
})

test("a child session does not request a prediction", async () => {
  const fixture = createFixture()
  const controller = start(fixture)
  fixture.setSession({ ...fixture.session(), parentId: "ses_parent" } as Session)
  fixture.fireChanged()
  await sleep(30)
  expect(controller.state().kind).toBe("idle")
  expect(fixture.calls.some((call) => call.path.endsWith("/generate"))).toBe(false)
  expect(fixture.ghost()).toBeUndefined()
})

test("a plain-text response is ignored by the strict JSON parser", async () => {
  const fixture = createFixture({
    generate: () => ({ ok: true, status: 200, json: { data: { text: SUGGESTION } }, text: "" }),
  })
  const controller = start(fixture)
  fixture.fireChanged()
  await waitFor(() => controller.state().kind === "failed")
  expect(fixture.ghost()).toBeUndefined()
})

test("typing hides the suggestion, clearing shows it again", async () => {
  const fixture = createFixture()
  const controller = start(fixture)
  fixture.fireChanged()
  await waitFor(() => controller.state().kind === "ready")

  fixture.setText("typing")
  expect(fixture.ghost()).toBeUndefined()
  expect(controller.state().kind).toBe("ready")

  fixture.setText("")
  expect(fixture.ghost()).toBe(`[→] ${SUGGESTION}`)
})

test("a busy session, a pending dialog, or another route hides the suggestion", async () => {
  const fixture = createFixture()
  const controller = start(fixture)
  fixture.fireChanged()
  await waitFor(() => controller.state().kind === "ready")

  fixture.setSession({ ...fixture.session(), status: "waiting-permission" } as Session)
  fixture.fireChanged()
  expect(fixture.ghost()).toBeUndefined()
  expect(controller.state().kind).toBe("idle")

  fixture.setSession({ ...fixture.session(), status: "idle" } as Session)
  fixture.fireChanged()
  await waitFor(() => controller.state().kind === "ready")

  fixture.setRouted(undefined)
  expect(controller.state().kind).toBe("idle")
  expect(fixture.ghost()).toBeUndefined()
})

test("a late result is dropped after invalidation", async () => {
  let resolveGenerate!: (response: ServerResponse) => void
  const pending = new Promise<ServerResponse>((resolve) => {
    resolveGenerate = resolve
  })
  const fixture = createFixture({
    generate: () => pending,
  })
  const controller = start(fixture)
  fixture.fireChanged()
  await waitFor(() => fixture.calls.some((call) => call.path === `/api/session/${sessionID}/generate`))

  fixture.fireEvent("session.execution.started", { sessionID })
  expect(controller.state().kind).toBe("idle")
  resolveGenerate({ ok: true, status: 200, json: { data: { text: RESPONSE } }, text: "" })
  await sleep(30)
  expect(controller.state().kind).toBe("idle")
  expect(fixture.ghost()).toBeUndefined()
})

test("Sessions.Changed accepts the reduced session record and falls back to version", async () => {
  const fixture = createFixture()
  const controller = start(fixture)
  const reduced = {
    id: sessionID,
    directory: "/tmp/gui",
    title: "GUI",
    busy: false,
    status: "idle",
    version: 1,
    cost: 0,
  } as unknown as Session

  fixture.fireChanged(reduced)
  await waitFor(() => controller.state().kind === "ready")
  expect(controller.state()).toMatchObject({ kind: "ready", sessionID: `${serverID}\n${sessionID}`, text: SUGGESTION })
  expect(fixture.ghost()).toBe(`[→] ${SUGGESTION}`)

  const fetches = () => fixture.calls.filter((call) => call.method === "GET" && call.path.includes("/message")).length
  const before = fetches()
  fixture.fireChanged({ ...reduced, version: 2 } as unknown as Session)
  await waitFor(() => fetches() === before + 1)
  await sleep(10)
  expect(fetches()).toBe(before + 1)
  expect(controller.state().kind).toBe("ready")
})

test("Sessions.Changed from another server is ignored when both serverIds are known", async () => {
  const fixture = createFixture()
  const controller = start(fixture)
  fixture.fireChanged({ ...fixture.session(), serverId: "other" } as Session)
  await sleep(30)
  expect(controller.state().kind).toBe("idle")
  expect(fixture.calls.some((call) => call.path.endsWith("/generate"))).toBe(false)
})

test("a session event without serverId still matches the routed session", async () => {
  const fixture = createFixture()
  const controller = start(fixture)
  fixture.events.Fire({
    type: "session.execution.succeeded",
    data: { sessionID },
    directory: "/tmp/gui",
  } as unknown as ServerEvent)
  await waitFor(() => controller.state().kind === "ready")
  expect(controller.state()).toMatchObject({ kind: "ready", text: SUGGESTION })
})

test("a session event from another server is ignored", async () => {
  const fixture = createFixture()
  const controller = start(fixture)
  fixture.fireEvent("session.execution.succeeded", { sessionID }, "other")
  await sleep(30)
  expect(controller.state().kind).toBe("idle")
  expect(fixture.calls.some((call) => call.path.endsWith("/generate"))).toBe(false)
})
