import { cpSync, existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"

/**
 * Copies the generated Psychoscript GUI contract from an OpenCode checkout.
 * The published `@opencode/plugin` does not ship these declarations yet, so
 * the repo carries a copy for type-checking and editor support.
 *
 * Set OPENCODE_GUI_TYPES to the `packages/desktop/plugins` directory of a
 * checkout; it defaults to `../upstream/opencode` next to this project.
 */
const source =
  process.env.OPENCODE_GUI_TYPES ?? join(process.cwd(), "..", "upstream", "opencode", "packages", "desktop", "plugins")
const target = join(process.cwd(), "types", "gui")

for (const file of ["opencode.d.ts", "plugin.schema.json", "types/plugin.d.ts"]) {
  if (!existsSync(join(source, file))) throw new Error(`missing ${join(source, file)}`)
}

mkdirSync(join(target, "types"), { recursive: true })
cpSync(join(source, "opencode.d.ts"), join(target, "opencode.d.ts"))
cpSync(join(source, "plugin.schema.json"), join(target, "plugin.schema.json"))
cpSync(join(source, "types", "plugin.d.ts"), join(target, "types", "plugin.d.ts"))
console.log(`synced GUI types from ${source}`)
