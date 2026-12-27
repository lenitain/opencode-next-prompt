import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

const ROOT = process.cwd()
const IGNORED_DIRECTORIES = new Set([".git", ".jj", "node_modules", "notes"])
const BANNED = /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u

const files: string[] = []

function walk(directory: string): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (IGNORED_DIRECTORIES.has(entry.name)) continue
    const path = join(directory, entry.name)
    if (entry.isDirectory()) walk(path)
    else if (entry.isFile()) files.push(path)
  }
}

walk(ROOT)

let failed = false
for (const file of files) {
  const lines = readFileSync(file, "utf8").split(/\r?\n/)
  for (const [index, line] of lines.entries()) {
    if (!BANNED.test(line)) continue
    console.error(`${relative(ROOT, file)}:${index + 1}: ${line}`)
    failed = true
  }
}

if (failed) process.exit(1)
console.log(`language check ok: ${files.length} files`)
