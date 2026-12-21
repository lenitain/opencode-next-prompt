import { afterEach, expect, test } from "bun:test"
import type { SessionMessageInfo } from "@opencode/client"
import { createGuiController, type GuiController } from "../src/controller.ts"
import { DEFAULT_OPTIONS, type Options } from "@opencode-next-prompt/core/options"

const SUGGESTION = "run the tests to confirm the fix"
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

function createFixture(input: { messages?: SessionMessageInfo[]; agents?: unknown[]; model?: string } = {}) {
  const routedChanged = signal<[Session | undefined]>()
  const changed = signal<[Session]>()
  const events = signal<[ServerEvent]>()
  const disposing = signal<[DisposeReason]>()
  const textChanged = signal<[string]>()
  const focusChanged = signal<[boolean]>()
  const calls: Array<{ method: string; path: string; body?: unknown; options?: ServerRequestOptions }> = []
  const toasts: ToastSpec[] = []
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
      if (method === "GET" && path === "/api/model") {
        const model = (id: string) => ({
          id,
          modelID: id,
          providerID: "acme",
          name: id,
          variants: [{ id: "low" }, { id: "high" }],
          capabilities: {},
          time: { released: 0 },
          cost: [],
          status: "active",
          enabled: true,
          limit: { context: 1, output: 1 },
        })
        return {
          ok: true,
          status: 200,
          json: { location: { directory: "/tmp/gui" }, data: [model("fast"), model("slow")] },
          text: "",
        }
      }
      if (method === "GET" && path === "/api/agent") {
        return {
          ok: true,
          status: 200,
          json: { location: { directory: "/tmp/gui" }, data: input.agents ?? [] },
          text: "",
        }
      }
      if (method === "POST" && path === "/api/session") {
        return { ok: true, status: 200, json: { data: { id: "ses_helper" } }, text: "" }
      }
      if (method === "POST" && path.endsWith("/generate")) {
        return { ok: true, status: 200, json: { data: { text: SUGGESTION } }, text: "" }
      }
      if (method === "DELETE") return { ok: true, status: 204, json: undefined, text: "" }
      return { ok: false, status: 500, json: undefined, text: "unexpected request" }
    },
    EncodeUri: (value: string) => encodeURIComponent(value),
    OnEvent: () => events,
  }

  const services: Record<string, unknown> = {
    Sessions: sessions,
    Server: server,
    Composer: composer,
    Toast: {
      Show(spec: ToastSpec) {
        toasts.push(spec)
        return { Dismiss() {} }
      },
      Info(title: string, description?: string) {
        toasts.push({ title, description, variant: "default" })
        return { Dismiss() {} }
      },
      Success(title: string, description?: string) {
        toasts.push({ title, description, variant: "success" })
        return { Dismiss() {} }
      },
      Error(title: string, description?: string) {
        toasts.push({ title, description, variant: "error" })
        return { Dismiss() {} }
      },
    },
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
    toasts,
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
    fireChanged: () => changed.Fire(session),
    fireEvent: (type: string, data: unknown) =>
      events.Fire({ type, data, serverId: serverID, directory: "/tmp/gui" } as ServerEvent),
  }
}

let controller: GuiController | undefined

afterEach(() => {
  controller?.dispose()
  controller = undefined
})

function start(fixture: ReturnType<typeof createFixture>, options: Partial<Options> = {}) {
  controller = createGuiController(fixture.ctx, { ...DEFAULT_OPTIONS, autoSubmit: false, ...options })
  return controller
}

test("a ready suggestion becomes composer ghost text and accepts into the composer", async () => {
  const fixture = createFixture()
  const controller = start(fixture)
  fixture.fireChanged()

  await waitFor(() => controller.state().kind === "ready")
  expect(controller.state()).toMatchObject({ kind: "ready", sessionID: `${serverID}\n${sessionID}`, text: SUGGESTION })
  expect(fixture.ghost()).toBe(`→ ${SUGGESTION}`)
  const enabled = fixture.command()?.enabled
  expect(typeof enabled === "function" ? enabled() : enabled).toBe(true)

  expect(controller.accept(false)).toBe(true)
  expect(fixture.text()).toBe(SUGGESTION)
  expect(fixture.composer.Focused()).toBe(true)
  expect(fixture.ghost()).toBeUndefined()

  // The suggestion stays ready: clearing the composer shows it again.
  fixture.setText("")
  expect(fixture.ghost()).toBe(`→ ${SUGGESTION}`)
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

test("the prediction runs in a helper session that is removed afterwards", async () => {
  const fixture = createFixture()
  const controller = start(fixture)
  fixture.fireChanged()
  await waitFor(() => controller.state().kind === "ready")

  const create = fixture.calls.find((call) => call.method === "POST" && call.path === "/api/session")
  expect(create?.body).toMatchObject({
    parentID: sessionID,
    title: "next-prompt-suggestion",
    model: { providerID: "acme", id: "fast", variant: "low" },
    permissions: [{ action: "*", resource: "*", effect: "deny" }],
  })
  const generate = fixture.calls.find((call) => call.method === "POST" && call.path.endsWith("/generate"))
  expect(generate?.path).toBe("/api/session/ses_helper/generate")
  expect(generate?.body).toMatchObject({ prompt: expect.stringContaining("Fixed it") })
  expect(fixture.calls.some((call) => call.method === "DELETE" && call.path === "/api/session/ses_helper")).toBe(true)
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
  expect(fixture.ghost()).toBe(`→ ${SUGGESTION}`)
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

test("an unknown configured model is reported and no helper session is created", async () => {
  const fixture = createFixture()
  const controller = start(fixture, { model: "acme/missing" })
  fixture.fireChanged()
  await waitFor(() => fixture.toasts.some((toast) => toast.variant === "error"))

  expect(fixture.toasts.some((toast) => toast.description?.includes("missing"))).toBe(true)
  expect(fixture.calls.some((call) => call.method === "POST" && call.path === "/api/session")).toBe(false)
  expect(controller.state().kind).toBe("idle")
})
