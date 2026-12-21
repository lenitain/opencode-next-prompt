import plugin = require("@opencode/plugin")
import { normalizeOptions } from "@opencode-next-prompt/core/options"
import { createGuiController } from "./controller.ts"

/**
 * GUI half of opencode-next-prompt (Desktop and Web). The app loads this as a
 * Psychoscript window half: the suggestion appears as inline composer ghost
 * text, and the accepted command fills the composer. The terminal half lives
 * in `packages/tui/src/index.ts`; both share the prediction prompt, store,
 * options and model resolution.
 */
export = plugin.defineWindow((ctx) => {
  const { options, warnings } = normalizeOptions(ctx.options)
  const toast = ctx.GetService("Toast")
  const i18n = ctx.GetService("I18n")

  for (const warning of warnings) {
    toast.Show({ title: "next-prompt", description: warning, variant: "default", duration: 10_000 })
  }
  if (options.autoSubmit) {
    toast.Show({
      title: "next-prompt",
      description: i18n.T("autoSubmit.unsupported"),
      variant: "default",
      duration: 10_000,
    })
  }

  createGuiController(ctx, options)
})
