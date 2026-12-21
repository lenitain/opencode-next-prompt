import { readFileSync } from "node:fs"

/**
 * Builds a package-specific GitHub release body for a package tag such as
 * `opencode-next-prompt-tui@0.1.0`: validates the package manifest against
 * the tag, finds the matching `## [x.y.z]` entry in that package's own
 * CHANGELOG.md, and prints the release notes.
 */
type PackageInfo = {
  name: string
  version: string
  engines: { opencode: string }
}

type ReleaseTarget = {
  name: string
  directory: string
  changelog: string
  clients: string
  config: string
}

const REPOSITORY = "https://github.com/lenitain/opencode-next-prompt"
const TARGETS: ReleaseTarget[] = [
  {
    name: "opencode-next-prompt-tui",
    directory: "packages/tui",
    changelog: "packages/tui/CHANGELOG.md",
    clients: "Terminal (TUI)",
    config: "`~/.config/opencode/cli.json`",
  },
  {
    name: "opencode-next-prompt-gui",
    directory: "packages/gui",
    changelog: "packages/gui/CHANGELOG.md",
    clients: "Desktop and Web",
    config: "global `opencode.json(c)`",
  },
]

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

const tag = process.argv[2]
const separator = tag?.lastIndexOf("@") ?? -1
if (!tag || separator <= 0) {
  fail("usage: bun tools/release-notes.ts <package>@<version>")
}
const packageName = tag.slice(0, separator)
const version = tag.slice(separator + 1)
if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`invalid version in release tag: ${tag}`)

const target = TARGETS.find((item) => item.name === packageName)
if (!target) fail(`unsupported package in release tag: ${packageName}`)

const manifestPath = `${target.directory}/package.json`
const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Partial<PackageInfo>
if (manifest.name !== target.name) {
  fail(`${manifestPath}: expected package ${target.name}, found ${manifest.name ?? "no name"}`)
}
if (manifest.version !== version) {
  fail(`${manifestPath}: version ${manifest.version ?? "missing"} does not match tag ${tag}`)
}
const opencode = manifest.engines?.opencode
if (!opencode) fail(`${manifestPath}: missing engines.opencode`)

const changelog = readFileSync(target.changelog, "utf8").split(/\r?\n/)
const heading = `## [${version}] - `
const start = changelog.findIndex((line) => line.startsWith(heading))
if (start === -1) fail(`${target.changelog}: missing section ${heading.trim()}`)
let end = start + 1
while (end < changelog.length && !changelog[end]?.startsWith("## ")) end += 1
const changes = changelog
  .slice(start + 1, end)
  .join("\n")
  .trim()
if (!changes) fail(`${target.changelog}: section for ${version} has no content`)

const opencodeFloor = opencode.replace(/^>=\s*/, "")
const lines = [
  "## Package",
  "",
  "| Package | Version | Clients | Configuration |",
  "| --- | --- | --- | --- |",
  `| [\`${target.name}\`](https://www.npmjs.com/package/${target.name}) | \`${version}\` | ${target.clients} | ${target.config} |`,
  "",
  `Requires OpenCode ${opencodeFloor} or later.`,
  "",
  "```sh",
  `opencode plugin add ${tag}`,
  "```",
  "",
  "## Changes",
  "",
  changes,
  "",
  `**Full changelog**: ${REPOSITORY}/blob/${tag}/${target.changelog}`,
  "",
]
console.log(lines.join("\n"))
