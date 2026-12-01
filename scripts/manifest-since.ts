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
 * The rewrite is textual (a manifest is source code, written back as the
 * author wrote it) and limited to `src/manifest*.ts` files of packages that
 * have a `src/manifest.ts`. `check-manifest-since.ts` holds the other half:
 * a sentinel must be written in one of those files, and none may survive
 * once the pending changesets are consumed.
 *
 * Usage (normally only through `bun run version-packages`):
 *   bun scripts/manifest-since.ts --rewrite                # version from the workspace
 *   bun scripts/manifest-since.ts --rewrite --version X.Y.Z
 *
 * Idempotent: with no sentinel left it changes nothing and exits 0. When it
 * changed a manifest it regenerates the docs that render `since`
 * (`gen-docs`), so the Version PR passes `gen-docs --check`.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

export const NEXT = 'next'

const REPO_ROOT = resolve(import.meta.dirname, '..')

/** `since: 'next'` / `since: "next"` — the property, not prose. */
const SENTINEL_RE = /(\bsince\s*:\s*)(['"])next\2/g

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

/** Compare two stable `MAJOR.MINOR.PATCH` versions. */
export function compareStable(a: string, b: string): number {
  const x = parseVersion(stableBase(a))
  const y = parseVersion(stableBase(b))
  if (!x || !y) throw new Error(`[Pyreon] manifest-since: cannot compare '${a}' and '${b}'.`)
  return x.major - y.major || x.minor - y.minor || x.patch - y.patch
}

/** Replace every `since: 'next'` in a source text with the stable form of `version`. */
export function rewriteSinceSentinel(text: string, version: string): { text: string; count: number } {
  const target = stableBase(version)
  let count = 0
  const out = text.replace(SENTINEL_RE, (_all, head: string, quote: string) => {
    count++
    return `${head}${quote}${target}${quote}`
  })
  return { text: out, count }
}

/** How many `since: 'next'` sentinels a source text holds. */
export function countSinceSentinels(text: string): number {
  return [...text.matchAll(SENTINEL_RE)].length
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
  return readdirSync(src)
    .filter((f) => /^manifest[\w.-]*\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .sort()
    .map((f) => join(src, f))
}

/** Rewrite every sentinel under `root`. Returns the files changed, with their sentinel counts. */
export function rewriteManifests(root: string, version: string): Array<{ file: string; count: number }> {
  const changed: Array<{ file: string; count: number }> = []
  for (const pkgDir of manifestPackageDirs(root)) {
    for (const file of manifestSourceFiles(pkgDir)) {
      const before = readFileSync(file, 'utf8')
      const { text, count } = rewriteSinceSentinel(before, version)
      if (count === 0) continue
      writeFileSync(file, text)
      changed.push({ file: relative(root, file), count })
    }
  }
  return changed
}

/** Every `## X.Y.Z[-pre]` heading of a CHANGELOG, as written. */
export function changelogVersions(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/^## (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\s*$/gm)) out.push(m[1] as string)
  return out
}

function walkChangelogs(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'lib' || entry.startsWith('.')) continue
    const full = join(dir, entry)
    let s
    try {
      s = statSync(full)
    } catch {
      continue
    }
    if (s.isDirectory()) walkChangelogs(full, out)
    else if (entry === 'CHANGELOG.md') out.push(full)
  }
}

export interface ReleaseHistory {
  /** Every stable version the fixed group has released, or is releasing in a Version PR. */
  released: Set<string>
  /** Per package directory: the stable versions in its own CHANGELOG. */
  perPackage: Map<string, string[]>
}

/**
 * The release history, read from the committed CHANGELOGs, so it needs no
 * network and no git tags (a CI checkout is shallow and tag-less). A
 * CHANGELOG heading is written by `changeset version`, so on a Version PR the
 * history already includes the version being cut, and on any other branch
 * it ends at the last version cut. Pre-release headings count as their
 * stable base (`1.0.0-rc.0` admits `since: '1.0.0'`, see the header).
 */
export function readReleaseHistory(root: string): ReleaseHistory {
  const files: string[] = []
  walkChangelogs(join(root, 'packages'), files)
  const released = new Set<string>()
  const perPackage = new Map<string, string[]>()
  for (const file of files) {
    const versions = changelogVersions(readFileSync(file, 'utf8')).map(stableBase)
    for (const v of versions) released.add(v)
    perPackage.set(relative(root, join(file, '..')), [...new Set(versions)].sort(compareStable))
  }
  return { released, perPackage }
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

function regenerateDocs(root: string): void {
  const r = spawnSync('bun', ['scripts/gen-docs.ts'], { cwd: root, stdio: 'inherit' })
  if (r.status !== 0) throw new Error('[Pyreon] manifest-since: gen-docs failed after the rewrite; run `bun run gen-docs` and commit the result.')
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
