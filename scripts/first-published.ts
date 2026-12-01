#!/usr/bin/env bun
/**
 * The first version each published package shipped on npm, recorded in
 * `scripts/first-published.json`.
 *
 * Why a record: a package's first publish is a hand-run bootstrap
 * (`bun scripts/publish.ts --only=<pkg>`, because OIDC cannot create a
 * package), at the fixed group's version at that moment and before the
 * package's first Version PR. So neither its CHANGELOG nor git's release
 * commits show that version: `@pyreon/time` shipped 0.53.0 on npm while its
 * CHANGELOG starts at 0.54.0, and `@pyreon/http` shipped 0.50.0 while its
 * CHANGELOG starts at 0.51.0. `check-manifest-since.ts` needs the real first
 * version, offline, so it is recorded here.
 *
 * How the record is kept:
 * - `bun scripts/first-published.ts --from-npm` fills it from the registry
 *   (read-only `npm view <pkg> time --json` per publishable package; a
 *   package npm does not have is left out). Run once, and to repair it.
 * - `publish.ts --only=<pkg>` (the bootstrap) records the package's version
 *   when the package has no entry yet, and resolves `since: 'next'` in that
 *   package's manifest to it (`recordBootstrap`), because npm now has those
 *   APIs at that version and the next Version PR would otherwise stamp them
 *   with a later one. Commit both changes.
 * - `bun scripts/first-published.ts --record <pkg> <version>` writes one
 *   entry by hand.
 *
 * The first version is the lowest version npm lists, ignoring placeholder
 * and snapshot prereleases (`0.0.0-stage`, `0.15.1-alpha-20260514`); a
 * changesets pre-mode version (`1.0.0-rc.0`) counts as its stable base.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { compareStable, parseVersion, rewritePackageManifests, stableBase } from './manifest-since'

const REPO_ROOT = resolve(import.meta.dirname, '..')
export const FIRST_PUBLISHED_FILE = 'scripts/first-published.json'

const HEADER =
  'First version of each package published to npm. Floor for manifest `since` (scripts/check-manifest-since.ts). ' +
  'Filled by `bun scripts/first-published.ts --from-npm`; `bun scripts/publish.ts --only=<pkg>` (the bootstrap) adds a new package. Do not guess an entry.'

export function readFirstPublished(root: string): Record<string, string> {
  const file = join(root, FIRST_PUBLISHED_FILE)
  if (!existsSync(file)) return {}
  const data = JSON.parse(readFileSync(file, 'utf8')) as { packages?: Record<string, string> }

  return data.packages ?? {}
}

export function writeFirstPublished(root: string, packages: Record<string, string>): void {
  const sorted = Object.fromEntries(Object.entries(packages).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  writeFileSync(join(root, FIRST_PUBLISHED_FILE), `${JSON.stringify({ '//': HEADER, packages: sorted }, null, 2)}\n`)
}

/** The first published version from `npm view <pkg> time --json`, or null when nothing real was published. */
export function firstPublishedFromTimes(times: Record<string, string>): string | null {
  const versions = Object.keys(times).filter((v) => {
    const parsed = parseVersion(v)
    if (!parsed) return false // `created`, `modified`
    if (parsed.pre === null) return true
    // A changesets pre-mode version (`rc.0`) is a real release; `0.0.0-stage` and snapshots are not.
    return /^[A-Za-z]+\.\d+$/.test(parsed.pre) && !(parsed.major === 0 && parsed.minor === 0 && parsed.patch === 0)
  })
  if (versions.length === 0) return null
  return versions.map(stableBase).sort(compareStable)[0] ?? null
}

/** Name → directory of every non-private `packages/<category>/<pkg>`. */
export function publishablePackages(root: string): Map<string, string> {
  const out = new Map<string, string>()
  const packagesDir = join(root, 'packages')
  for (const category of readdirSync(packagesDir).sort()) {
    const categoryDir = join(packagesDir, category)
    if (!statSync(categoryDir).isDirectory()) continue
    for (const pkg of readdirSync(categoryDir).sort()) {
      const file = join(categoryDir, pkg, 'package.json')
      if (!existsSync(file)) continue
      const json = JSON.parse(readFileSync(file, 'utf8')) as { name?: string; private?: boolean }
      if (json.name && !json.private) out.set(json.name, join(categoryDir, pkg))
    }
  }

  return out
}

export interface BootstrapRecord {
  /** The version recorded, or null when the package already had an entry (nothing changed). */
  recorded: string | null
  /** Manifest files whose `since: 'next'` became the bootstrap version. */
  rewritten: Array<{ file: string; count: number }>
}

/**
 * After a package's first publish (`publish.ts --only`): record its version,
 * and resolve `'next'` in its manifest to that version. A package that
 * already has an entry was not bootstrapped now, so nothing changes.
 */
export function recordBootstrap(root: string, name: string, version: string, pkgDir: string): BootstrapRecord {
  const record = readFirstPublished(root)
  if (record[name]) return { recorded: null, rewritten: [] }
  const first = stableBase(version)
  writeFirstPublished(root, { ...record, [name]: first })

  return { recorded: first, rewritten: rewritePackageManifests(root, pkgDir, version) }
}

function npmTimes(name: string): Record<string, string> | null {
  const r = spawnSync('npm', ['view', name, 'time', '--json'], { encoding: 'utf8' })
  if (r.status !== 0) {
    if (/E404|404 Not Found/i.test(r.stderr)) return null
    throw new Error(`[Pyreon] first-published: npm view ${name} failed: ${r.stderr.trim()}`)
  }

  return JSON.parse(r.stdout) as Record<string, string>
}

if (import.meta.main) {
  const argv = process.argv.slice(2)
  if (argv[0] === '--from-npm') {
    const record: Record<string, string> = {}
    for (const name of publishablePackages(REPO_ROOT).keys()) {
      const times = npmTimes(name)
      const first = times ? firstPublishedFromTimes(times) : null
      if (first) record[name] = first
      console.log(`${name}: ${first ?? '(not on npm)'}`)
    }
    writeFirstPublished(REPO_ROOT, record)
    console.log(`[first-published] wrote ${Object.keys(record).length} entries to ${FIRST_PUBLISHED_FILE}`)
  } else if (argv[0] === '--record' && argv[1] && argv[2] && parseVersion(argv[2])) {
    writeFirstPublished(REPO_ROOT, { ...readFirstPublished(REPO_ROOT), [argv[1]]: stableBase(argv[2]) })
    console.log(`[first-published] ${argv[1]}: ${stableBase(argv[2])}`)
  } else {
    console.error('usage: bun scripts/first-published.ts --from-npm | --record <pkg> <version>')
    process.exit(2)
  }
}
