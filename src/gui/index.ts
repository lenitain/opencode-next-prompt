import { Command, ComposerPill, Plugin } from "@opencode/plugin/gui"
import { normalizeOptions } from "../options.ts"
import { createGuiController } from "./controller.ts"
import en from "./i18n/en.ts"

/**
 * Desktop half of opencode-next-prompt. The app renders the suggestion as a
 * composer pill: click it, or press the accept key while the composer is
 * focused and empty, to fill the prompt.
 */
export default Plugin.define({
  i18n: { en },
  setup(ctx) {
    const { options, warnings } = normalizeOptions(ctx.options)
    for (const warning of warnings) {
      ctx.toast.show({ title: "next-prompt", description: warning, variant: "error", duration: 10_000 })
    }
    if (options.autoSubmit) {
      ctx.toast.show({
        title: "next-prompt",
        description: ctx.t("autoSubmit.unsupported"),
        variant: "default",
        duration: 10_000,
      })
    }

    const controller = createGuiController(ctx, options)

    ctx.add(Command, (): Command => ({
      id: "accept",
      title: ctx.t("command.title"),
      description: ctx.t("command.description"),
      section: "prompt",
      hidden: true,
      bind: options.acceptKey,
      editable: true,
      enabled: (() => {
        const session = ctx.sessions.current()
        return session !== undefined && controller.canAccept(session)
      })(),
      run: () => (controller.accept(true) ? undefined : false),
    }))

    ctx.add(ComposerPill, {
      id: "suggestion",
      show: controller.view,
    })

    return () => controller.dispose()
  },
})
