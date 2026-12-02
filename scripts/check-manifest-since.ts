#!/usr/bin/env bun
/**
 * check-manifest-since — every manifest `since` is a version its package was
 * actually published at, or the `'next'` sentinel while the change is
 * unreleased.
 *
 * ## The failure this catches
 *
 * `since` is rendered as "Added in vX.Y.Z" in the MCP API reference and was
 * written by hand. Nothing compared it with what shipped: a new entry was
 * written as `0.55.1` while other open changes carried `minor` changesets
 * that make the release `0.56.0`. Issue #4977.
 *
 * ## The rules
 *
 * For each `since` (an api entry's, its `deprecated.since`, and the
 * manifest's own), all offline:
 *
 * - A version must be one the package was PUBLISHED at: a heading in its
 *   CHANGELOG, or its first published version from
 *   `scripts/first-published.json` (a package's first publish is a hand-run
 *   bootstrap before its first Version PR, so its CHANGELOG starts later
 *   than npm does). It may not be older than that first published version
 *   nor newer than the package's `package.json` version. On a Version PR the
 *   CHANGELOG already holds the version being cut, so it passes there and
 *   nowhere earlier. A package with neither has never been published, so
 *   only `'next'` is valid in it. A package with a CHANGELOG but no
 *   first-published entry fails: its floor is unknown.
 * - `'next'` needs a pending changeset. On the Version PR every changeset is
 *   consumed, so a `'next'` left there is one the rewrite did not reach.
 * - Every `'next'` value must be reached by the release-time rewrite
 *   (`manifest-since.ts`), checked PER ENTRY: the package's manifest is
 *   loaded once more from a copy with the rewrite applied, and any value
 *   still `'next'` (made by a helper default, a variable, a spread) fails.
 * - `'next'` on an API that already shipped fails: its name is in the
 *   package's manifest at the last release tag (`v<X.Y.Z>`, from git). With
 *   no such tag in the checkout this check is skipped, and the output says
 *   so.
 *
 * Usage:
 *   bun scripts/check-manifest-since.ts [--json]
 *   bun scripts/check-manifest-since.ts --diff-base origin/main <ref>...
 *     Checks each ref MERGED into the base (git merge-tree, nothing checked
 *     out), with this checkout's gate: run it before merging a set of open
 *     PRs, because two PRs that each pass can fail together (a hand-written
 *     future version in one, this gate in the other). Fetch a PR head with
 *     `git fetch origin pull/<N>/head:refs/pr/<N>` and pass `refs/pr/<N>`.
 */

import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { findManifests, type LoadedManifest, type PackageManifest } from '../packages/internals/manifest/src'
import { FIRST_PUBLISHED_FILE, readFirstPublished } from './first-published'
import {
  compareStable,
  NEXT,
  packageChangelogVersions,
  parseVersion,
  pendingChangesets,
  rewritePackageManifests,
  stableBase,
} from './manifest-since'

const REPO_ROOT = resolve(import.meta.dirname, '..')

/** The version the per-entry probe rewrites sentinels to. */
const PROBE_VERSION = '999.999.999'

export interface SinceValue {
  /** Where the value sits, for the message: `api CommandError`, `deprecated MyApi`, `manifest`. */
  where: string
  value: string
  kind: 'api' | 'deprecated' | 'manifest'
  /** The api entry's name (`api` / `deprecated`). */
  entry?: string
}

export interface PackageSince {
  name: string
  /** `packages/<category>/<pkg>`, relative to the repo root. */
  dir: string
  version: string
  values: SinceValue[]
  /** Stable versions in the package's own CHANGELOG, ascending. */
  changelog: string[]
  /** From `scripts/first-published.json`. */
  firstPublished: string | null
  /** `where` of each `'next'` value the release-time rewrite does not reach. */
  unreachedNext: string[]
  /** API names in the package's manifest at the last release tag; null when unknown. */
  releasedNames: Set<string> | null
}

export interface SinceInput {
  packages: PackageSince[]
  pending: string[]
  /** Checks that were skipped, and why. */
  notes: string[]
}

export function sinceValues(manifest: PackageManifest): SinceValue[] {
  const values: SinceValue[] = []
  if (manifest.since) values.push({ where: 'manifest', value: manifest.since, kind: 'manifest' })
  for (const entry of manifest.api ?? []) {
    if (entry.since) values.push({ where: `api ${entry.name}`, value: entry.since, kind: 'api', entry: entry.name })
    if (entry.deprecated?.since) {
      values.push({ where: `deprecated ${entry.name}`, value: entry.deprecated.since, kind: 'deprecated', entry: entry.name })
    }
  }

  return values
}

export function checkManifestSince({ packages, pending }: Pick<SinceInput, 'packages' | 'pending'>): string[] {
  const findings: string[] = []
  for (const pkg of packages) {
    const current = stableBase(pkg.version)
    const published = [...new Set([...pkg.changelog, ...(pkg.firstPublished ? [pkg.firstPublished] : [])])].sort(compareStable)
    if (pkg.changelog.length > 0 && !pkg.firstPublished) {
      findings.push(
        `${pkg.name} has released versions (CHANGELOG.md) but no entry in scripts/first-published.json, so its first published version is unknown. Add it: bun scripts/first-published.ts --from-npm (or --record ${pkg.name} <version>).`,
      )
    }
    const unreached = new Set(pkg.unreachedNext)
    for (const { where, value, kind, entry } of pkg.values) {
      const at = `${pkg.name} ${where}: since '${value}'`
      if (value === NEXT) {
        if (pending.length === 0) {
          findings.push(
            `${at} — no changeset is pending, so nothing will release it. On a Version PR the release-time rewrite (scripts/manifest-since.ts --rewrite) missed it; anywhere else, add the changeset for the change that added the API (bun changeset).`,
          )
        }
        if (unreached.has(where)) {
          findings.push(
            `${at} — the release-time rewrite does not reach this value (it is not a literal \`since: 'next'\` property in ${pkg.dir}/src/manifest*.ts; a helper default or a variable produced it). Write the literal on the entry, or let the entry's own \`since\` win over the helper's.`,
          )
        }
        if (kind === 'api' && entry !== undefined && pkg.releasedNames?.has(entry)) {
          findings.push(
            `${at} — ${entry} already shipped (it is in the manifest at the last release tag), so the rewrite would stamp it with a later version. Use the version it shipped in.`,
          )
        }
        continue
      }
      const parsed = parseVersion(value)
      if (!parsed || parsed.pre !== null) {
        findings.push(`${at} — not a stable MAJOR.MINOR.PATCH version. Write 'next' for an unreleased API.`)
        continue
      }
      const floor = pkg.firstPublished ?? published[0]
      if (floor === undefined) {
        findings.push(`${at} — ${pkg.name} has never been published (no CHANGELOG.md, no scripts/first-published.json entry). Write 'next'.`)
      } else if (compareStable(value, floor) < 0) {
        findings.push(`${at} — predates ${pkg.name}'s first published version, ${floor}. The earliest an API can have shipped is '${floor}'.`)
      } else if (compareStable(value, current) > 0) {
        findings.push(
          `${at} — newer than ${pkg.name}'s version ${pkg.version}, so it has not shipped. The next release is computed by the Version PR; write 'next' and it is filled in there.`,
        )
      } else if (!published.includes(value)) {
        findings.push(
          `${at} — ${pkg.name} was never published at ${value} (its CHANGELOG headings and first published version ${floor}). Use the release that shipped the API.`,
        )
      }
    }
  }

  return findings
}

// ── reading a repo ───────────────────────────────────────────────────────

/**
 * A scratch directory for manifest copies. It sits under `node_modules/.cache`
 * so no other tool scans it, and gets its own
 * `node_modules/@pyreon/manifest` link: with the isolated linker that package
 * is only in each package's own `node_modules`, and it is the one runtime
 * import a manifest makes (the rest are type imports).
 */
function scratchDir(moduleRoot: string, prefix: string): string {
  const base = join(moduleRoot, 'node_modules', '.cache', 'manifest-since')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, prefix))
  const manifestPkg = join(moduleRoot, 'packages', 'internals', 'manifest')
  if (existsSync(manifestPkg)) {
    mkdirSync(join(dir, 'node_modules', '@pyreon'), { recursive: true })
    symlinkSync(manifestPkg, join(dir, 'node_modules', '@pyreon', 'manifest'))
  }

  return dir
}

const TEST_PATH = /(^|\/)(tests|__tests__)(\/|$)|\.test\.tsx?$/

/**
 * The `where` of every `'next'` value the rewrite leaves untouched: load the
 * package once more from a copy whose manifests went through the rewrite.
 */
async function unreachedSentinels(
  root: string,
  moduleRoot: string,
  pkgDir: string,
  name: string,
  load: (root: string) => Promise<LoadedManifest[]>,
): Promise<string[]> {
  const scratch = scratchDir(moduleRoot, 'probe-')
  try {
    cpSync(join(root, 'package.json'), join(scratch, 'package.json'))
    const copy = join(scratch, relative(root, pkgDir))
    cpSync(join(pkgDir, 'src'), join(copy, 'src'), { recursive: true, filter: (src) => !TEST_PATH.test(relative(pkgDir, src)) })
    cpSync(join(pkgDir, 'package.json'), join(copy, 'package.json'))
    rewritePackageManifests(scratch, copy, PROBE_VERSION)
    const probed = (await load(scratch)).find((m) => m.manifest.name === name)
    if (!probed) return [`manifest (the rewritten copy of ${name} did not load)`]

    return sinceValues(probed.manifest)
      .filter((v) => v.value === NEXT)
      .map((v) => v.where)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/** The highest `vX.Y.Z` tag at or below `current` (a Version PR's own version is not tagged yet). */
export function pickReleaseTag(tags: string[], current: string): string | null {
  const stable = tags
    .filter((t) => /^v\d+\.\d+\.\d+$/.test(t))
    .filter((t) => compareStable(t.slice(1), current) <= 0)
    .sort((a, b) => compareStable(a.slice(1), b.slice(1)))

  return stable.at(-1) ?? null
}

function git(gitDir: string, args: string[], input?: Buffer) {
  return spawnSync('git', args, { cwd: gitDir, maxBuffer: 1 << 30, ...(input ? { input } : {}) })
}

/** Extract `paths` of a tree-ish into `dest` (`git archive | tar -x`). */
function extractTree(gitDir: string, treeish: string, paths: string[], dest: string): void {
  const archive = git(gitDir, ['archive', '--format=tar', treeish, '--', ...paths])
  if (archive.status !== 0) throw new Error(`[Pyreon] check-manifest-since: git archive ${treeish} failed: ${archive.stderr.toString().trim()}`)
  const tar = spawnSync('tar', ['-x', '-C', dest], { input: archive.stdout })
  if (tar.status !== 0) throw new Error(`[Pyreon] check-manifest-since: tar failed: ${tar.stderr.toString().trim()}`)
}

/** API names of a package's manifest at a release tag; an empty set when the package was not in that release. */
async function releasedApiNames({
  gitDir,
  moduleRoot,
  tag,
  relDir,
  name,
  load,
}: {
  gitDir: string
  moduleRoot: string
  tag: string
  relDir: string
  name: string
  load: (root: string) => Promise<LoadedManifest[]>
}): Promise<Set<string>> {
  if (git(gitDir, ['cat-file', '-e', `${tag}:${relDir}/src/manifest.ts`]).status !== 0) return new Set()
  const scratch = scratchDir(moduleRoot, 'released-')
  try {
    extractTree(gitDir, tag, ['package.json', `${relDir}/src`, `${relDir}/package.json`], scratch)
    const released = (await load(scratch)).find((m) => m.manifest.name === name)
    return new Set((released?.manifest.api ?? []).map((e) => e.name))
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

export interface ReadOptions {
  /** `findManifests`; a test passes its own for a fixture the runner cannot import from. */
  load?: (root: string) => Promise<LoadedManifest[]>
  /** The git repository for the release-tag lookup (default: `root`). */
  gitDir?: string
  /** Where scratch copies go so their imports resolve (default: `gitDir`). */
  moduleRoot?: string
  /** Override the already-shipped lookup (tests). Return null for "unknown". */
  releasedNames?: (pkg: { name: string; dir: string; version: string }) => Promise<Set<string> | null>
}

/** Collect a repo's manifests into the gate's input. */
export async function readRepoSinceInput(root: string, options: ReadOptions = {}): Promise<SinceInput> {
  const load = options.load ?? findManifests
  const gitDir = options.gitDir ?? root
  const moduleRoot = options.moduleRoot ?? gitDir
  const first = readFirstPublished(root)
  const notes: string[] = []
  const manifests = await load(root)
  const packages: PackageSince[] = []
  let tag: string | null | undefined
  for (const { path, manifest } of manifests) {
    const pkgDir = dirname(dirname(path))
    const dir = relative(root, pkgDir)
    const values = sinceValues(manifest)
    const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as { version: string }
    const hasNext = values.some((v) => v.value === NEXT)
    const unreachedNext = hasNext ? await unreachedSentinels(root, moduleRoot, pkgDir, manifest.name, load) : []
    let releasedNames: Set<string> | null = null
    if (values.some((v) => v.kind === 'api' && v.value === NEXT)) {
      if (options.releasedNames) {
        releasedNames = await options.releasedNames({ name: manifest.name, dir, version })
      } else {
        if (tag === undefined) {
          const tags = git(gitDir, ['tag', '-l', 'v*'])
          tag = tags.status === 0 ? pickReleaseTag(tags.stdout.toString().split('\n').filter(Boolean), version) : null
          if (tag === null) notes.push(`no release tag (v<X.Y.Z>) in this checkout: skipped the "'next' on an API that already shipped" check.`)
        }
        if (tag) releasedNames = await releasedApiNames({ gitDir, moduleRoot, tag, relDir: dir, name: manifest.name, load })
      }
    }
    packages.push({
      name: manifest.name,
      dir,
      version,
      values,
      changelog: packageChangelogVersions(pkgDir),
      firstPublished: first[manifest.name] ?? null,
      unreachedNext,
      releasedNames,
    })
  }

  return { packages, pending: pendingChangesets(root), notes }
}

// ── sweeping open PRs ────────────────────────────────────────────────────

/** What the gate reads from a tree: nothing else is extracted. */
const SWEEP_PATHS = [
  'package.json',
  '.changeset',
  'scripts/first-published.json',
  ':(glob)packages/*/*/package.json',
  ':(glob)packages/*/*/CHANGELOG.md',
  ':(glob)packages/*/*/src/manifest*',
]

export interface SweepResult {
  ref: string
  findings: string[]
  /** Set when the ref could not be checked (a merge conflict). */
  error?: string
}

/** Check each ref merged into `base` (no checkout), with this checkout's gate. */
export async function sweep(gitDir: string, base: string, refs: string[]): Promise<SweepResult[]> {
  const results: SweepResult[] = []
  for (const ref of refs) {
    const merge = git(gitDir, ['merge-tree', '--write-tree', '--name-only', '--no-messages', base, ref])
    const tree = merge.stdout.toString().split('\n')[0]?.trim()
    if (merge.status !== 0 || !tree) {
      results.push({ ref, findings: [], error: `does not merge cleanly into ${base}; resolve the conflict, then sweep again` })
      continue
    }
    if (git(gitDir, ['cat-file', '-e', `${tree}:${FIRST_PUBLISHED_FILE}`]).status !== 0) {
      results.push({
        ref,
        findings: [],
        error: `the merge has no ${FIRST_PUBLISHED_FILE}; sweep against a base that contains this gate (origin/main once #4999 is merged, or its branch)`,
      })
      continue
    }
    const scratch = scratchDir(gitDir, 'sweep-')
    try {
      extractTree(gitDir, tree, SWEEP_PATHS, scratch)
      const input = await readRepoSinceInput(scratch, { gitDir, moduleRoot: gitDir })
      results.push({ ref, findings: checkManifestSince(input) })
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  }

  return results
}

if (import.meta.main) {
  const argv = process.argv.slice(2)
  const sweepAt = argv.indexOf('--diff-base')
  if (sweepAt >= 0) {
    const base = argv[sweepAt + 1]
    const refs = argv.slice(sweepAt + 2).filter((a) => !a.startsWith('--'))
    if (!base || refs.length === 0) {
      console.error('usage: bun scripts/check-manifest-since.ts --diff-base <base> <ref>...')
      process.exit(2)
    }
    let failed = 0
    for (const { ref, findings, error } of await sweep(REPO_ROOT, base, refs)) {
      if (error) {
        failed++
        console.error(`✗ ${ref}: ${error}`)
      } else if (findings.length > 0) {
        failed++
        console.error(`✗ ${ref} merged into ${base}:`)
        for (const f of findings) console.error(`    - ${f}`)
      } else {
        console.log(`✓ ${ref} merged into ${base}`)
      }
    }
    process.exit(failed === 0 ? 0 : 1)
  }

  const input = await readRepoSinceInput(REPO_ROOT)
  const findings = checkManifestSince(input)
  const checked = input.packages.reduce((n, p) => n + p.values.length, 0)
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ ok: findings.length === 0, checked, findings, notes: input.notes }, null, 2))
  } else {
    for (const note of input.notes) console.log(`[check-manifest-since] note: ${note}`)
    if (findings.length === 0) {
      console.log(`[check-manifest-since] OK — ${checked} since value(s) across ${input.packages.length} manifests.`)
    } else {
      console.error(`[check-manifest-since] ${findings.length} problem(s):\n`)
      for (const f of findings) console.error(`  - ${f}`)
      console.error(`\nA new or newly deprecated API takes since: 'next' (see .agents/rules/workflow.md, "Manifest since versions").`)
    }
  }
  process.exit(findings.length === 0 ? 0 : 1)
}
