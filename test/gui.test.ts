import { afterEach, expect, test } from "bun:test"
import { createRoot, createSignal, type Accessor } from "solid-js"
import {
  Command,
  ComposerPill,
  type ComposerPillProps,
  type Context,
  type MountedSession,
  type SessionScreen,
} from "@opencode/plugin/gui"
import { createGuiController, type GuiController } from "../src/gui/controller.ts"
import gui from "../src/gui/index.ts"
import { DEFAULT_OPTIONS } from "../src/options.ts"

const SESSION_ID = "ses_gui"
const SESSION_KEY = `sidecar\n${SESSION_ID}`
const SUGGESTION = "跑一下测试确认修复"

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(predicate: () => boolean, timeoutMs = 1_500): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timed out")
    await sleep(5)
  }
}

type Handler = (event: { type: string; data: any }) => void

function createFixture() {
  const [current, setCurrent] = createSignal<MountedSession | undefined>(undefined)
  const [text, setText] = createSignal("")
  let focused = false
  let status: "idle" | "running" = "idle"
  let permissions: any[] = []
  let forms: any[] = []
  let queued: any[] = []
  const handlers = new Map<string, Set<Handler>>()
  const toasts: any[] = []
  const added: Array<{ registry: unknown; item: any }> = []
  const generateCalls: any[] = []

  const composer = {
    text: () => text(),
    insert(value: string) {
      setText((previous) => previous + value)
    },
    focus() {
      focused = true
    },
    focused: () => focused,
  }

  const screen = { composer } as unknown as SessionScreen

  const info = {
    id: SESSION_ID,
    location: { directory: "/tmp/gui" },
    model: { providerID: "acme", id: "fast" },
  }

  const data = {
    on(type: string, handler: Handler) {
      const set = handlers.get(type) ?? new Set<Handler>()
      set.add(handler)
      handlers.set(type, set)
      return () => set.delete(handler)
    },
    session: {
      status: () => status,
      get: () => info,
      family: () => [],
      message: {
        list: () => [
          { id: "msg_u1", type: "user", text: "修复登录问题" },
          {
            id: "msg_a1",
            type: "assistant",
            content: [{ type: "text", text: "已经修好了，原因是时区判断写反了。" }],
          },
        ],
        sync: async () => {},
      },
      permission: { list: () => permissions },
      form: { list: () => forms },
      pending: { list: () => queued },
    },
    location: {
      agent: { list: () => [] },
      model: { list: () => [{ id: "fast", providerID: "acme", variants: [{ id: "low" }] }] },
      provider: { list: () => [{ id: "acme" }] },
    },
  }

  const client = {
    session: {
      create: async () => ({ id: "ses_helper" }),
      generate: async (input: any) => {
        generateCalls.push(input)
        return { text: SUGGESTION }
      },
      remove: async () => {},
    },
  }

  const session = {
    key: SESSION_KEY,
    id: SESSION_ID,
    tab: "tab",
    pending: false,
    server: { id: "sidecar", data, client },
    location: { directory: "/tmp/gui" },
    visit: {},
    directory: "/tmp/gui",
    local: true,
    background: [],
  } as unknown as MountedSession

  const ctx = {
    options: {},
    id: "opencode-next-prompt",
    sessions: { current },
    screen: { current: () => screen },
    keybinds: { keybind: () => [] },
    toast: {
      show(options: any) {
        toasts.push(options)
        return { dismiss() {} }
      },
    },
    add(registry: unknown, item: any) {
      added.push({ registry, item })
      return () => {}
    },
    t: (key: string) => key,
  } as unknown as Context

  const emit = (type: string, event: { type: string; data: any }) => {
    for (const handler of handlers.get(type) ?? []) handler(event)
  }

  return {
    session,
    screen,
    ctx,
    setCurrent,
    setText,
    text: text as Accessor<string>,
    setStatus: (next: "idle" | "running") => {
      status = next
    },
    setPermissions: (next: any[]) => {
      permissions = next
    },
    setForms: (next: any[]) => {
      forms = next
    },
    setQueued: (next: any[]) => {
      queued = next
    },
    emit,
    toasts,
    added,
    generateCalls,
  }
}

let disposeRoot: (() => void) | undefined
let controller: GuiController | undefined

afterEach(() => {
  disposeRoot?.()
  disposeRoot = undefined
  controller = undefined
})

test("a GUI suggestion appears as a pill and fills the composer", async () => {
  const fixture = createFixture()
  fixture.setCurrent(fixture.session)

  createRoot((dispose) => {
    disposeRoot = dispose
    controller = createGuiController(fixture.ctx, { ...DEFAULT_OPTIONS, autoSubmit: false })
  })

  fixture.emit("session.status", { type: "session.status", data: { sessionID: SESSION_ID, status: { type: "idle" } } })
  await waitFor(() => controller?.state().kind === "ready")
  expect(controller?.state()).toMatchObject({ kind: "ready", sessionID: SESSION_KEY, text: SUGGESTION })

  const input = { session: fixture.session, screen: fixture.screen } as ComposerPillProps
  const view = controller?.view(input)
  expect(view?.label).toBe(`→ ${SUGGESTION}`)
  expect(view?.title).toBe(SUGGESTION)

  expect(controller?.accept(false)).toBe(true)
  expect(fixture.text()).toBe(SUGGESTION)

  // Accepting does not consume the suggestion: deleting the text shows it again.
  fixture.setText("")
  expect(controller?.view(input)?.label).toBe(`→ ${SUGGESTION}`)
})

test("a pending dialog, queued message, or draft hides the pill", async () => {
  const fixture = createFixture()
  fixture.setCurrent(fixture.session)

  createRoot((dispose) => {
    disposeRoot = dispose
    controller = createGuiController(fixture.ctx, { ...DEFAULT_OPTIONS, autoSubmit: false })
  })

  fixture.emit("session.status", { type: "session.status", data: { sessionID: SESSION_ID, status: { type: "idle" } } })
  await waitFor(() => controller?.state().kind === "ready")

  const input = { session: fixture.session, screen: fixture.screen } as ComposerPillProps
  expect(controller?.view(input)).toBeDefined()

  fixture.setPermissions([{ id: "permission" }])
  expect(controller?.view(input)).toBeUndefined()
  fixture.setPermissions([])

  fixture.setForms([{ id: "form" }])
  expect(controller?.view(input)).toBeUndefined()
  fixture.setForms([])

  fixture.setQueued([{ id: "message" }])
  expect(controller?.view(input)).toBeUndefined()
  fixture.setQueued([])

  fixture.setText("typing")
  expect(controller?.view(input)).toBeUndefined()
})

test("switching sessions discards the suggestion", async () => {
  const fixture = createFixture()
  fixture.setCurrent(fixture.session)

  createRoot((dispose) => {
    disposeRoot = dispose
    controller = createGuiController(fixture.ctx, { ...DEFAULT_OPTIONS, autoSubmit: false })
  })

  fixture.emit("session.status", { type: "session.status", data: { sessionID: SESSION_ID, status: { type: "idle" } } })
  await waitFor(() => controller?.state().kind === "ready")

  fixture.setCurrent(undefined)
  await sleep(0)
  expect(controller?.state().kind).toBe("idle")
})

test("the desktop entry registers the accept command and the composer pill", async () => {
  const fixture = createFixture()
  fixture.setCurrent(fixture.session)

  createRoot((dispose) => {
    disposeRoot = dispose
    gui.setup?.(fixture.ctx as any)
  })

  fixture.emit("session.status", { type: "session.status", data: { sessionID: SESSION_ID, status: { type: "idle" } } })
  await waitFor(() => {
    const entry = fixture.added.find((item) => item.registry === Command)
    const command = typeof entry?.item === "function" ? entry.item() : entry?.item
    return command?.enabled === true
  })

  const commandEntry = fixture.added.find((item) => item.registry === Command)
  const command = typeof commandEntry?.item === "function" ? commandEntry.item() : commandEntry?.item
  expect(command).toMatchObject({ id: "accept", bind: "right", editable: true, enabled: true })

  const pillEntry = fixture.added.find((item) => item.registry === ComposerPill)
  const view = pillEntry?.item.show({ session: fixture.session, screen: fixture.screen } as ComposerPillProps)
  expect(view?.label).toBe(`→ ${SUGGESTION}`)

  fixture.screen.composer.focus()
  expect(command.run()).toBeUndefined()
  expect(fixture.text()).toBe(SUGGESTION)
})
