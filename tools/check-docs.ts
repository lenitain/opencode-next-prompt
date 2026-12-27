import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"

/**
 * Checks Markdown links in the repository: relative targets and absolute
 * GitHub URLs into this repository must resolve to workspace files, and a
 * fragment on a Markdown target must match a heading anchor.
 */
const ROOT = process.cwd()
const REPO_BLOB = "https://github.com/lenitain/opencode-next-prompt/blob/main/"
const IGNORED_DIRECTORIES = new Set([".git", ".jj", "node_modules", "notes"])

function markdownFiles(): string[] {
  const files: string[] = []
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (IGNORED_DIRECTORIES.has(entry.name)) continue
      const path = join(directory, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile() && entry.name.endsWith(".md")) files.push(relative(ROOT, path))
    }
  }
  walk(ROOT)
  return files
}

function slug(text: string): string {
  return text
    .replace(/`([^`]*)`/g, "$1")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
}

function anchors(file: string): Set<string> {
  const result = new Set<string>()
  const counts = new Map<string, number>()
  for (const line of withoutCodeBlocks(readFileSync(file, "utf8")).split(/\r?\n/)) {
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!match?.[2]) continue
    const base = slug(match[2])
    const count = counts.get(base) ?? 0
    counts.set(base, count + 1)
    result.add(count === 0 ? base : `${base}-${count}`)
  }
  return result
}

function withoutCodeBlocks(text: string): string {
  let fenced = false
  return text
    .split(/\r?\n/)
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fenced = !fenced
        return ""
      }
      return fenced ? "" : line
    })
    .join("\n")
}

function splitFragment(target: string): [string, string | undefined] {
  const index = target.indexOf("#")
  if (index === -1) return [target, undefined]
  return [target.slice(0, index), target.slice(index + 1)]
}

const files = markdownFiles()
const failures: string[] = []
let linkCount = 0

for (const sourceFile of files) {
  const text = withoutCodeBlocks(readFileSync(join(ROOT, sourceFile), "utf8"))
  const targets: string[] = []
  for (const match of text.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g)) {
    if (match[1]) targets.push(match[1].replace(/^<|>$/g, ""))
  }
  for (const match of text.matchAll(/^\s*\[[^\]]+\]:\s*(\S+)/gm)) {
    if (match[1]) targets.push(match[1].replace(/^<|>$/g, ""))
  }

  for (const rawTarget of targets) {
    linkCount += 1
    let targetPath: string
    let fragment: string | undefined

    if (rawTarget.startsWith(REPO_BLOB)) {
      const [rawPath, rawFragment] = splitFragment(rawTarget.slice(REPO_BLOB.length))
      targetPath = join(ROOT, decodeURIComponent((rawPath.split("?")[0] ?? rawPath).replace(/\/$/, "")))
      fragment = rawFragment === undefined ? undefined : decodeURIComponent(rawFragment)
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(rawTarget)) {
      continue
    } else if (rawTarget.startsWith("#")) {
      targetPath = join(ROOT, sourceFile)
      fragment = decodeURIComponent(rawTarget.slice(1))
    } else {
      const [rawPath, rawFragment] = splitFragment(rawTarget)
      targetPath = resolve(
        dirname(join(ROOT, sourceFile)),
        decodeURIComponent((rawPath.split("?")[0] ?? rawPath).replace(/\/$/, "")),
      )
      fragment = rawFragment === undefined ? undefined : decodeURIComponent(rawFragment)
    }

    if (!existsSync(targetPath)) {
      failures.push(`${sourceFile}: missing target ${rawTarget}`)
      continue
    }
    if (!fragment || !targetPath.endsWith(".md") || !statSync(targetPath).isFile()) continue
    const id = fragment.toLowerCase()
    if (!anchors(targetPath).has(id)) {
      failures.push(`${sourceFile}: missing heading anchor ${rawTarget}`)
    }
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(failure)
  process.exit(1)
}
console.log(`docs check ok: ${files.length} files, ${linkCount} links`)
