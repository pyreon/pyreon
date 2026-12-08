#!/usr/bin/env bun
/**
 * Manifest `since` versions: the release history they are checked against,
 * and the release-time rewrite of the `'next'` sentinel.
 *
 * A manifest entry's `since` says which release first shipped an API. The
 * number cannot be known while the change is open: every package is in one
 * changesets `fixed` group, and the release is whatever the Version PR
 * computes from ALL pending changesets (a `patch` today becomes `0.56.0`
 * when another open PR carries a `minor`). So a new API is written with
 * `since: 'next'`, and this script, run by `version-packages` right after
 * `changeset version`, replaces every sentinel with the version being cut.
 * The Version PR therefore carries the real numbers, and so do the docs
 * published from it.
 *
 * Pre-release mode (`.changeset/pre.json`, the `1.0.0-rc.N` series): the
 * sentinel becomes the STABLE version (`1.0.0`), not the candidate. A reader
 * of the 1.0 docs needs "added in 1.0.0"; which candidate first carried an
 * API is history that stops mattering at the stable cut, and a `since`
 * pinned to an rc would read as a pre-release dependency forever.
 *
 * The rewrite edits source as the author wrote it, but finds the sentinels
 * by PARSING (oxc-parser): only a property `since` whose value is the string
 * literal `'next'`, never a comment or an example string. It is limited to
 * `src/manifest*.ts` files of packages that have a `src/manifest.ts`.
 * `check-manifest-since.ts` holds the other half: every `'next'` value must
 * be reached by this rewrite (checked per entry), and none may survive once
 * the pending changesets are consumed.
 *
 * Usage (normally only through `bun run version-packages`):
 *   bun scripts/manifest-since.ts --rewrite                # version from the workspace
 *   bun scripts/manifest-since.ts --rewrite --version X.Y.Z
 *
 * Idempotent: with no sentinel left it changes nothing and exits 0. When it
 * changed a manifest it regenerates the docs that render `since`
 * (`gen-docs`, which reads manifests and `@pyreon/manifest` from source, so it
 * needs no built `lib/`), so the Version PR passes `gen-docs --check`. If that
 * regeneration fails it warns and exits 0: the manifests carry the right
 * numbers, and the Version PR's Docs Sync check names the stale file.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { parseSync } from 'oxc-parser'

export const NEXT = 'next'

const REPO_ROOT = resolve(import.meta.dirname, '..')

export interface Version {
  major: number
  minor: number
  patch: number
  pre: string | null
}

export function parseVersion(text: string): Version | null {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(text.trim())
  if (!m) return null
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ?? null }
}

/** `1.0.0-rc.2` → `1.0.0`; a stable version is returned unchanged. */
export function stableBase(version: string): string {
  const v = parseVersion(version)
  if (!v) throw new Error(`[Pyreon] manifest-since: '${version}' is not a MAJOR.MINOR.PATCH version.`)
  return `${v.major}.${v.minor}.${v.patch}`
}

/** Compare two versions by their stable `MAJOR.MINOR.PATCH`. */
export function compareStable(a: string, b: string): number {
  const x = parseVersion(stableBase(a))
  const y = parseVersion(stableBase(b))
  if (!x || !y) throw new Error(`[Pyreon] manifest-since: cannot compare '${a}' and '${b}'.`)

  return x.major - y.major || x.minor - y.minor || x.patch - y.patch
}

interface Span {
  start: number
  end: number
  quote: string
}

type AstNode = { type?: unknown; [key: string]: unknown }

function isSinceKey(key: unknown): boolean {
  const k = key as AstNode | undefined
  if (!k) return false
  return (k.type === 'Identifier' && k.name === 'since') || (k.type === 'Literal' && k.value === 'since')
}

/**
 * The `'next'` value literals of `since` properties in a source file
 * (UTF-16 offsets, as `String#slice` takes them). Comments, example strings
 * and other keys never match. Throws on a file that does not parse.
 */
export function findSinceSentinels(text: string, filename = 'manifest.ts'): Span[] {
  const parsed = parseSync(filename, text)
  if (parsed.errors.length > 0) {
    throw new Error(`[Pyreon] manifest-since: ${filename} does not parse (${parsed.errors[0]?.message ?? 'syntax error'}); fix it before rewriting.`)
  }
  const spans: Span[] = []
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) visit(child)
      return
    }
    if (!node || typeof node !== 'object') return
    const n = node as AstNode
    if (n.type === 'Property' && !n.computed && isSinceKey(n.key)) {
      const value = n.value as AstNode
      if (value.type === 'Literal' && value.value === NEXT) {
        const start = value.start as number
        spans.push({ start, end: value.end as number, quote: text[start] ?? "'" })
      }
    }
    for (const [key, child] of Object.entries(n)) {
      if (key !== 'parent' && child && typeof child === 'object') visit(child)
    }
  }
  visit(parsed.program)

  return spans.sort((a, b) => a.start - b.start)
}

/** Replace every `since: 'next'` in a source text with the stable form of `version`. */
export function rewriteSinceSentinel(text: string, version: string, filename = 'manifest.ts'): { text: string; count: number } {
  const target = stableBase(version)
  const spans = findSinceSentinels(text, filename)
  let out = text
  for (const { start, end, quote } of [...spans].reverse()) out = `${out.slice(0, start)}${quote}${target}${quote}${out.slice(end)}`

  return { text: out, count: spans.length }
}

/** How many `since: 'next'` sentinels a source text holds. */
export function countSinceSentinels(text: string, filename = 'manifest.ts'): number {
  return findSinceSentinels(text, filename).length
}

/** The package directories (`packages/<category>/<pkg>`) that have a `src/manifest.ts`. */
export function manifestPackageDirs(root: string): string[] {
  const out: string[] = []
  const packagesDir = join(root, 'packages')
  for (const category of readdirSync(packagesDir).sort()) {
    const categoryDir = join(packagesDir, category)
    if (!statSync(categoryDir).isDirectory()) continue
    for (const pkg of readdirSync(categoryDir).sort()) {
      const pkgDir = join(categoryDir, pkg)
      if (existsSync(join(pkgDir, 'src', 'manifest.ts'))) out.push(pkgDir)
    }
  }

  return out
}

/** The files of one package the rewrite reaches: `src/manifest*.ts(x)`. */
export function manifestSourceFiles(pkgDir: string): string[] {
  const src = join(pkgDir, 'src')
  if (!existsSync(src)) return []
  return readdirSync(src)
    .filter((f) => /^manifest[\w.-]*\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .sort()
    .map((f) => join(src, f))
}

/** Rewrite the sentinels of one package. Returns the files changed (relative to `root`), with their counts. */
export function rewritePackageManifests(root: string, pkgDir: string, version: string): Array<{ file: string; count: number }> {
  const changed: Array<{ file: string; count: number }> = []
  for (const file of manifestSourceFiles(pkgDir)) {
    const before = readFileSync(file, 'utf8')
    const { text, count } = rewriteSinceSentinel(before, version, file)
    if (count === 0) continue
    writeFileSync(file, text)
    changed.push({ file: relative(root, file), count })
  }

  return changed
}

/** Rewrite every sentinel under `root`. Returns the files changed, with their sentinel counts. */
export function rewriteManifests(root: string, version: string): Array<{ file: string; count: number }> {
  return manifestPackageDirs(root).flatMap((pkgDir) => rewritePackageManifests(root, pkgDir, version))
}

/** Every `## X.Y.Z[-pre]` heading of a CHANGELOG, as written. */
export function changelogVersions(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/^## (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\s*$/gm)) out.push(m[1] as string)
  return out
}

/**
 * The stable versions in a package's own CHANGELOG, ascending. A CHANGELOG
 * heading is written by `changeset version`, so on a Version PR it already
 * holds the version being cut. Pre-release headings count as their stable
 * base (`1.0.0-rc.0` admits `since: '1.0.0'`, see the header). It does NOT
 * hold the bootstrap version a package was first published at by hand:
 * that is in `scripts/first-published.json`.
 */
export function packageChangelogVersions(pkgDir: string): string[] {
  const file = join(pkgDir, 'CHANGELOG.md')
  if (!existsSync(file)) return []
  return [...new Set(changelogVersions(readFileSync(file, 'utf8')).map(stableBase))].sort(compareStable)
}

/** The fixed group's version, read from `@pyreon/core`. */
export function workspaceVersion(root: string): string {
  const pkg = JSON.parse(readFileSync(join(root, 'packages/core/core/package.json'), 'utf8')) as { version: string }
  return pkg.version
}

/** The changesets not yet consumed by a Version PR (`.changeset/*.md`, less any pre-mode record). */
export function pendingChangesets(root: string): string[] {
  const dir = join(root, '.changeset')
  if (!existsSync(dir)) return []
  let consumed = new Set<string>()
  const prePath = join(dir, 'pre.json')
  if (existsSync(prePath)) {
    const pre = JSON.parse(readFileSync(prePath, 'utf8')) as { changesets?: string[] }
    consumed = new Set(pre.changesets ?? [])
  }

  return readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .map((f) => f.slice(0, -3))
    .filter((id) => !consumed.has(id))
    .sort()
}

/** Regenerate the docs that render `since`. Never throws: a failure is a warning the Version PR's Docs Sync turns red. */
export function regenerateDocs(root: string, run: (root: string) => number | null = defaultGenDocs): boolean {
  let status: number | null
  try {
    status = run(root)
  } catch {
    status = null
  }
  if (status === 0) return true
  console.warn(
    '::warning title=manifest-since::gen-docs failed after the since rewrite. The manifests carry the right versions; ' +
      'the generated docs are stale and the Version PR Docs Sync check will say so. Run `bun run gen-docs` on the Version PR branch and push.',
  )

  return false
}

function defaultGenDocs(root: string): number | null {
  return spawnSync('bun', ['scripts/gen-docs.ts'], { cwd: root, stdio: 'inherit' }).status
}

if (import.meta.main) {
  const argv = process.argv.slice(2)
  if (!argv.includes('--rewrite')) {
    console.error('usage: bun scripts/manifest-since.ts --rewrite [--version X.Y.Z]')
    process.exit(2)
  }
  const flag = argv.indexOf('--version')
  const version = flag >= 0 ? argv[flag + 1] : workspaceVersion(REPO_ROOT)
  if (!version || !parseVersion(version)) {
    console.error(`[Pyreon] manifest-since: '${version ?? ''}' is not a version.`)
    process.exit(2)
  }
  const changed = rewriteManifests(REPO_ROOT, version)
  if (changed.length === 0) {
    console.log(`[manifest-since] no \`since: 'next'\` sentinel; nothing to rewrite (version ${version}).`)
  } else {
    for (const { file, count } of changed) console.log(`[manifest-since] ${file}: ${count} × 'next' → '${stableBase(version)}'`)
    regenerateDocs(REPO_ROOT)
  }
}
