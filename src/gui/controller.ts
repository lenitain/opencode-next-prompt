import type { OpenCodeClient, SessionInfo } from "@opencode/client"
import type { ComposerPillProps, ComposerPillView, Context, MountedSession, SessionScreen } from "@opencode/plugin/gui"
import { createKeyed } from "@opencode/plugin/gui"
import { createSignal, onCleanup, type Accessor } from "solid-js"
import { createPredictor, type Predictor } from "../predict.ts"
import { createSuggestionStore, type SuggestionState } from "../state.ts"
import type { Options } from "../options.ts"
import { NEXT_PROMPT_AGENT_IDS, resolvePredictionModel } from "../model.ts"
import { buildPrompt, collectConversation, lastTurnKey } from "../conversation.ts"
import { debug } from "../debug.ts"
import { errorMessage } from "../errors.ts"

const ARROW_KEYS: Record<string, string> = {
  right: "→",
  left: "←",
  up: "↑",
  down: "↓",
}

function displayKey(key: string): string {
  const lower = key.toLowerCase()
  return ARROW_KEYS[lower] ?? (lower === "tab" ? "Tab" : key)
}

export type GuiController = {
  /** The current suggestion, reactive for the composer pill and the accept command. */
  state: Accessor<SuggestionState>
  /** What the composer pill shows for one mounted composer. */
  view(input: ComposerPillProps): ComposerPillView | undefined
  /** Whether the accept key may run for the routed session. */
  canAccept(session: MountedSession): boolean
  /** Fill the routed composer with the suggestion. */
  accept(requireFocus: boolean): boolean
  dispose(): void
}

/**
 * The desktop counterpart of the TUI plugin's state machine. It observes the
 * routed session through the same `ServerRef.data` store the TUI gets as
 * `context.data`, predicts one turn in a disposable helper session, and keeps
 * the suggestion until the turn, session, revert, or compaction changes it.
 */
export function createGuiController(ctx: Context, options: Options): GuiController {
  const store = createSuggestionStore()
  const [state, setState] = createSignal<SuggestionState>(store.read())
  const unsubscribeStore = store.subscribe(setState)

  let disposed = false
  let activeKey: string | undefined
  let reportedModelIssue: string | undefined
  let reportedModelWarning: string | undefined
  let predictor: Predictor | undefined
  let predictorClient: OpenCodeClient | undefined

  const routed = () => ctx.sessions.current()
  const screen = () => ctx.screen.current()

  function resetIssues(): void {
    reportedModelIssue = undefined
    reportedModelWarning = undefined
  }

  function showModelNotice(message: string, variant: "error" | "default"): void {
    const previous = variant === "error" ? reportedModelIssue : reportedModelWarning
    if (previous === message) return
    if (variant === "error") reportedModelIssue = message
    else reportedModelWarning = message
    ctx.toast.show({ title: "next-prompt", description: message, variant, duration: 8_000 })
  }

  function invalidate(): void {
    store.discard()
    void predictor?.dispose()
    predictor = undefined
    predictorClient = undefined
  }

  function predictorFor(session: MountedSession): Predictor {
    const client = session.server.client
    if (!predictor || predictorClient !== client) {
      void predictor?.dispose()
      predictor = createPredictor(client, { timeoutMs: options.timeoutMs })
      predictorClient = client
    }
    return predictor
  }

  function decisionPoint(session: MountedSession): string | undefined {
    const data = session.server.data
    if (data.session.status(session.id) !== "idle") return "session not idle"

    let info: SessionInfo | undefined
    try {
      info = data.session.get(session.id)
    } catch {
      return "session not loaded"
    }

    // The session view shows a child's own permission but a root's whole
    // family, so mirror that scope instead of checking one list.
    const members = info?.parentID ? [session.id] : [...new Set([session.id, ...data.session.family(session.id)])]
    if (members.some((id) => (data.session.permission.list(id)?.length ?? 0) > 0)) return "permission pending"

    const location = info?.location ?? session.location
    if ((data.session.form.list("global", location)?.length ?? 0) > 0) return "form pending"
    if (members.some((id) => (data.session.form.list(id, location)?.length ?? 0) > 0)) return "form pending"
    if (data.session.pending.list(session.id).length > 0) return "message queued"
    return undefined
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

    const blocker = decisionPoint(session)
    if (blocker) {
      debug("skip", blocker)
      return
    }

    const data = session.server.data
    let messages = data.session.message.list(session.id)
    if (messages.length === 0) {
      try {
        await data.session.message.sync(session.id)
      } catch (error) {
        debug("message sync failed", errorMessage(error))
      }
      if (disposed || routed()?.key !== session.key) return
      messages = data.session.message.list(session.id)
    }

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

    const conversation = collectConversation(messages, options.includeToolContext)
    if (conversation.turns.at(-1)?.role !== "assistant") {
      debug("skip", "no assistant reply")
      return
    }

    let info: SessionInfo
    try {
      info = data.session.get(session.id)
    } catch (error) {
      debug("skip", `session unavailable: ${errorMessage(error)}`)
      return
    }

    const location = info.location ?? session.location
    const resolution = resolvePredictionModel({
      spec: options.model,
      variant: options.variant,
      sessionModel: info.model,
      data,
      location,
    })
    if (resolution.issue) {
      showModelNotice(resolution.issue, "error")
      return
    }
    reportedModelIssue = undefined
    if (resolution.warning) showModelNotice(resolution.warning, "default")
    else reportedModelWarning = undefined

    const selected = resolution.model
      ? { providerID: resolution.model.providerID, id: resolution.model.id, variant: resolution.model.variant }
      : undefined
    const agent = (data.location.agent.list(location) ?? []).find((item) => NEXT_PROMPT_AGENT_IDS.includes(item.id))?.id

    // The store is keyed by the session's cross-server key, not by its id:
    // two servers can use the same session id.
    const generation = store.beginPredict(session.key, turnKey)
    if (generation === null) {
      debug("skip", "store busy")
      return
    }

    try {
      debug("predicting", { sessionID: session.id, model: selected, source: resolution.model?.source, agent })
      const result = await predictorFor(session).predict({
        sessionID: session.id,
        prompt: buildPrompt(conversation),
        ...(agent ? { agent } : {}),
        ...(selected ? { model: selected } : {}),
      })
      debug("predict result", { ok: result.ok, length: result.ok ? (result.text?.length ?? 0) : -1 })
      store.settle(generation, turnKey, result.ok ? result.text : null)
    } catch (error) {
      debug("prediction failed", errorMessage(error))
      store.settle(generation, turnKey, null)
    }
  }

  function acceptHint(): string {
    const keys = ctx.keybinds.keybind(`${ctx.id}.accept`)
    return keys.length > 0 ? keys.join("+") : displayKey(options.acceptKey)
  }

  function view(input: ComposerPillProps): ComposerPillView | undefined {
    const current = state()
    if (current.kind !== "ready" || current.sessionID !== input.session.key) return
    const session = routed()
    if (!session || session.key !== input.session.key) return
    const currentScreen = screen()
    if (!currentScreen || currentScreen.composer.text() !== "") return
    if (decisionPoint(session)) return

    return {
      label: `${acceptHint()} ${current.text}`,
      title: current.text,
      run: () => {
        accept(false)
      },
    }
  }

  function canAccept(session: MountedSession): boolean {
    const current = state()
    if (current.kind !== "ready" || current.sessionID !== session.key) return false
    if (decisionPoint(session)) return false
    const currentScreen = screen()
    if (!currentScreen) return false
    return currentScreen.composer.text() === ""
  }

  function accept(requireFocus: boolean): boolean {
    const session = routed()
    const currentScreen = screen()
    if (!session || !currentScreen) return false
    if (!canAccept(session)) return false
    if (requireFocus && !currentScreen.composer.focused()) return false

    const current = state()
    if (current.kind !== "ready") return false
    debug("accept key", { length: current.text.length })
    currentScreen.composer.insert(current.text)
    currentScreen.composer.focus()
    // The suggestion stays ready: deleting the text shows it again.
    return true
  }

  /**
   * Re-subscribes to the routed session. `createKeyed` gives each session its
   * own owner, so switching sessions removes the old listeners and disposes
   * the in-flight prediction.
   */
  createKeyed(
    () => ctx.sessions.current(),
    (session) => {
      if (activeKey !== session.key) {
        activeKey = session.key
        resetIssues()
        invalidate()
      }

      const data = session.server.data
      const offs: Array<() => void> = []
      type IdleEventType =
        | "session.execution.succeeded"
        | "session.execution.interrupted"
        | "session.execution.failed"
        | "session.compaction.ended"
        | "session.idle"
      const watches = (type: IdleEventType): void => {
        offs.push(
          data.on(type, (event) => {
            if (event.data.sessionID !== session.id) return
            if (routed()?.key !== session.key) return
            debug(type)
            requestPrediction()
          }),
        )
      }

      offs.push(
        data.on("session.status", (event) => {
          if (event.data.sessionID !== session.id) return
          if (routed()?.key !== session.key) return
          const type = event.data.status.type
          debug("session.status event", { type })
          if (type === "busy") invalidate()
          else if (type === "idle") requestPrediction()
        }),
      )

      offs.push(
        data.on("session.execution.started", (event) => {
          if (event.data.sessionID !== session.id) return
          if (routed()?.key !== session.key) return
          debug("execution started")
          invalidate()
        }),
      )

      for (const type of [
        "session.execution.succeeded",
        "session.execution.interrupted",
        "session.execution.failed",
        "session.compaction.ended",
        "session.idle",
      ] as const) {
        watches(type)
      }

      for (const type of ["session.revert.staged", "session.revert.committed"] as const) {
        offs.push(
          data.on(type, (event) => {
            if (event.data.sessionID === session.id && routed()?.key === session.key) invalidate()
          }),
        )
      }

      offs.push(
        data.on("session.revert.cleared", (event) => {
          if (event.data.sessionID === session.id && routed()?.key === session.key) requestPrediction()
        }),
      )

      offs.push(
        data.on("session.compaction.started", (event) => {
          if (event.data.sessionID === session.id && routed()?.key === session.key) invalidate()
        }),
      )

      offs.push(
        data.on("session.deleted", (event) => {
          if (event.data.sessionID === session.id) {
            activeKey = undefined
            invalidate()
          }
        }),
      )

      onCleanup(() => {
        for (const off of offs) off()
      })
    },
    {
      equals: (a, b) => a?.key === b?.key,
      otherwise: () => {
        activeKey = undefined
        invalidate()
      },
    },
  )

  onCleanup(() => {
    disposed = true
    unsubscribeStore()
    invalidate()
  })

  return {
    state,
    view,
    canAccept,
    accept,
    dispose(): void {
      disposed = true
      unsubscribeStore()
      invalidate()
    },
  }
}
