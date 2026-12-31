import type { SessionMessageInfo } from "@opencode/client"
import { buildPrompt, lastTurnKey, latestTurnHasReply } from "@opencode-next-prompt/core/conversation"
import { debug } from "@opencode-next-prompt/core/debug"
import { errorMessage } from "@opencode-next-prompt/core/errors"
import type { Options } from "@opencode-next-prompt/core/options"
import { createSuggestionStore, type SuggestionState } from "@opencode-next-prompt/core/state"
import { createGuiPredictor, payload } from "./predict.ts"

const ARROW_KEYS: Record<string, string> = {
  right: "→",
  arrowright: "→",
  left: "←",
  arrowleft: "←",
  up: "↑",
  arrowup: "↑",
  down: "↓",
  arrowdown: "↓",
}

function displayKey(key: string): string {
  return key
    .split("+")
    .map((part) => ARROW_KEYS[part.toLowerCase()] ?? part)
    .join("+")
}

/**
 * Fields read from a `Sessions.Changed` payload. The host sends a reduced
 * session record (`id`, `directory`, `title`, `busy`, `status`, `version`,
 * `cost`), so `serverId` and `messagesVersion` may be absent.
 */
type SessionUpdate = Pick<Session, "id" | "busy" | "version"> &
  Partial<Pick<Session, "serverId" | "status" | "messagesVersion">>

type SessionIdentity = { id: string | undefined; serverId?: string }

function sessionKey(session: Session): string {
  return `${session.serverId}\n${session.id}`
}

function statusOf(session: Pick<Session, "status" | "busy">): SessionStatus {
  return session.status ?? (session.busy ? "busy" : "idle")
}

function sameServer(left: string | undefined, right: string | undefined): boolean {
  return left === undefined || right === undefined || left === right
}

function matchesSession(identity: SessionIdentity, current: Session): boolean {
  return identity.id === current.id && sameServer(identity.serverId, current.serverId)
}

function versionOf(session: SessionUpdate): number {
  return session.messagesVersion ?? session.version
}

export type GuiController = {
  readonly state: () => SuggestionState
  canAccept(session: Session | null): boolean
  accept(requireFocus: boolean): boolean
  dispose(): void
}

/**
 * The GUI half of the suggestion state machine (Desktop and Web). It watches
 * the routed session through the app's `Sessions` service, requests one
 * prediction through `session.generate` on the routed session over
 * `Server.RequestAsync`, and renders the suggestion as inline composer ghost
 * text. The accept command fills the active composer, leaving the suggestion
 * ready.
 */
export function createGuiController(ctx: WindowContext, options: Options): GuiController {
  const sessions = ctx.GetService("Sessions")
  const server = ctx.GetService("Server")
  const composer = ctx.GetService("Composer")
  const commands = ctx.GetService("Commands")
  const i18n = ctx.GetService("I18n")

  const changed = ctx.CreateSignal()
  const store = createSuggestionStore()
  const predictor = createGuiPredictor(server)
  const connections: Connection[] = []

  let disposed = false
  let lastStatus: SessionStatus | undefined
  let lastChangeVersion: number | undefined
  let lastGhost: string | undefined

  const routed = (): Session | null => sessions.Routed()

  store.subscribe(() => {
    changed.Fire()
    syncGhost()
  })

  function invalidate(): void {
    predictor.dispose()
    store.discard()
    lastStatus = undefined
    lastChangeVersion = undefined
  }

  async function fetchMessages(session: Session): Promise<SessionMessageInfo[]> {
    const response = await server.RequestAsync(
      "GET",
      `/api/session/${server.EncodeUri(session.id)}/message?order=desc&limit=30`,
      undefined,
      { server: session.serverId, directory: session.directory, timeout: requestTimeout() },
    )
    const messages = payload<SessionMessageInfo[]>(response)
    return Array.isArray(messages) ? [...messages].reverse() : []
  }

  function requestTimeout(): number {
    return Math.max(1, Math.min(300, Math.ceil(options.timeoutMs / 1000)))
  }

  function requestPrediction(): void {
    if (disposed) return
    void maybePredict().catch((error) => debug("prediction crashed", errorMessage(error)))
  }

  async function maybePredict(): Promise<void> {
    if (disposed) return
    const session = routed()
    if (!session) {
      debug("skip", "no session route")
      return
    }
    const key = sessionKey(session)
    if (statusOf(session) !== "idle") {
      debug("skip", "session not idle")
      return
    }
    if (session.parentId) {
      debug("skip", "child session")
      return
    }

    let messages: SessionMessageInfo[]
    try {
      messages = await fetchMessages(session)
    } catch (error) {
      debug("message fetch failed", errorMessage(error))
      return
    }
    if (disposed) return
    const afterMessages = routed()
    if (!afterMessages || sessionKey(afterMessages) !== key) return

    const turnKey = lastTurnKey(messages)
    if (!turnKey) {
      debug("skip", "no user message")
      return
    }

    const current = store.read()
    if (current.kind !== "idle") {
      if (current.turnKey === turnKey) {
        debug("skip", "turn already settled")
        return
      }
      invalidate()
    }

    if (!latestTurnHasReply(messages)) {
      debug("skip", "no assistant reply")
      return
    }

    const generation = store.beginPredict(key, turnKey)
    if (generation === null) {
      debug("skip", "store busy")
      return
    }

    try {
      debug("predicting", { sessionID: session.id })
      const result = await predictor.predict({
        session,
        prompt: buildPrompt(),
        timeoutMs: options.timeoutMs,
      })
      if (disposed) return
      debug("predict result", { length: result.text?.length ?? 0 })
      store.settle(generation, turnKey, result.text)
    } catch (error) {
      debug("prediction failed", errorMessage(error))
      store.settle(generation, turnKey, null)
    }
  }

  function hint(): string {
    return displayKey(commands.Keybind(`${ctx.id}.accept`) ?? options.acceptKey)
  }

  function canAccept(session: Session | null): boolean {
    if (!session) return false
    const current = store.read()
    if (current.kind !== "ready" || current.sessionID !== sessionKey(session)) return false
    if (!composer.Active()) return false
    if (statusOf(session) !== "idle") return false
    if (session.parentId) return false
    return composer.Text() === ""
  }

  function accept(requireFocus: boolean): boolean {
    const session = routed()
    if (!session || !canAccept(session)) return false
    if (requireFocus && !composer.Focused()) return false
    const current = store.read()
    if (current.kind !== "ready") return false
    debug("accept", { length: current.text.length })
    composer.InsertText(current.text)
    composer.Focus()
    // The suggestion stays ready: clearing the composer shows it again.
    return true
  }

  function syncGhost(): void {
    if (disposed) return
    const session = routed()
    const current = store.read()
    const ready =
      session !== null &&
      current.kind === "ready" &&
      current.sessionID === sessionKey(session) &&
      composer.Active() &&
      statusOf(session) === "idle" &&
      composer.Text() === ""
    const text = ready && current.kind === "ready" ? current.text : undefined
    const desired = text !== undefined && options.showAcceptKey ? `[${hint()}] ${text}` : text
    if (desired === lastGhost) return
    lastGhost = desired
    try {
      if (desired) composer.SetGhostText(desired)
      else composer.ClearGhostText()
    } catch (error) {
      debug("ghost text failed", errorMessage(error))
    }
  }

  ctx.AddCommand({
    id: "accept",
    title: i18n.T("command.title"),
    description: i18n.T("command.description"),
    section: "prompt",
    bind: options.acceptKey,
    editable: true,
    enabled: () => {
      changed.Version()
      return canAccept(sessions.Routed())
    },
    run: () => (accept(true) ? undefined : false),
  })

  connections.push(
    sessions.RoutedChanged.Connect(() => {
      invalidate()
      syncGhost()
    }),
  )

  connections.push(
    sessions.Changed.Connect((session: SessionUpdate) => {
      const current = sessions.Routed()
      if (!current || !matchesSession(session, current)) return
      const status = statusOf(session)
      const statusChanged = status !== lastStatus
      const version = versionOf(session)
      const versionChanged = version !== lastChangeVersion
      lastStatus = status
      lastChangeVersion = version
      if (status !== "idle") {
        invalidate()
        return
      }
      if (statusChanged || versionChanged) requestPrediction()
      syncGhost()
    }),
  )

  connections.push(composer.TextChanged.Connect(() => syncGhost()))
  connections.push(composer.FocusChanged.Connect(() => syncGhost()))

  connections.push(
    server.OnEvent("session.", { server: "*" }).Connect((event) => {
      const session = routed()
      if (!session) return
      if (!matchesSession({ id: event.data?.sessionID, serverId: event.serverId }, session)) return
      switch (event.type) {
        case "session.execution.started":
        case "session.compaction.started":
        case "session.revert.staged":
        case "session.revert.committed":
          debug(event.type)
          invalidate()
          syncGhost()
          return
        case "session.revert.cleared":
        case "session.execution.succeeded":
        case "session.execution.interrupted":
        case "session.execution.failed":
        case "session.compaction.ended":
        case "session.idle":
          debug(event.type)
          requestPrediction()
          return
        case "session.status": {
          const type = event.data?.status?.type
          debug("session.status", type)
          if (type === "busy") {
            invalidate()
            syncGhost()
          } else if (type === "idle") {
            requestPrediction()
          }
          return
        }
        case "session.deleted":
          invalidate()
          syncGhost()
          return
      }
    }),
  )

  ctx.Disposing.Connect(() => dispose())

  function dispose(): void {
    if (disposed) return
    disposed = true
    for (const connection of connections) connection.Disconnect()
    connections.length = 0
    predictor.dispose()
    store.discard()
    lastGhost = undefined
    try {
      composer.ClearGhostText()
    } catch (error) {
      debug("ghost text cleanup failed", errorMessage(error))
    }
  }

  return {
    state: () => store.read(),
    canAccept,
    accept,
    dispose,
  }
}
