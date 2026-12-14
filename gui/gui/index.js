"use strict";
const plugin = require("@opencode/plugin");
const options_ts_1 = require("../options.js");
const controller_ts_1 = require("./controller.js");
module.exports = plugin.defineWindow((ctx) => {
    const { options, warnings } = (0, options_ts_1.normalizeOptions)(ctx.options);
    const toast = ctx.GetService("Toast");
    const i18n = ctx.GetService("I18n");
    for (const warning of warnings) {
        toast.Show({ title: "next-prompt", description: warning, variant: "default", duration: 10_000 });
    }
    if (options.autoSubmit) {
        toast.Show({
            title: "next-prompt",
            description: i18n.T("autoSubmit.unsupported"),
            variant: "default",
            duration: 10_000,
        });
    }
    (0, controller_ts_1.createGuiController)(ctx, options);
});
