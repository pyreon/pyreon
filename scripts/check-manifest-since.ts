#!/usr/bin/env bun
/**
 * check-manifest-since — every manifest `since` is a real release of its
 * package, or the `'next'` sentinel while the change is unreleased.
 *
 * ## The failure this catches
 *
 * `since` is rendered as "Added in vX.Y.Z" in the MCP API reference and the
 * docs, and was written by hand. Nothing compared it with what shipped:
 * seven packages first released in 0.54.0 claimed `since: '0.53.0'` on all
 * 360 entries, because each package's manifest helper forced the version the
 * workspace was at when the package was written; and a new entry was written
 * as `0.55.1` while other open changes carried `minor` changesets that make
 * the release `0.56.0`. Issue #4977.
 *
 * ## The rules
 *
 * For each `since` (an api entry's, its `deprecated.since`, and the
 * manifest's own), with the release history read from the committed
 * CHANGELOGs (`readReleaseHistory`, no network):
 *
 * - a version must be a release the fixed group has cut, no older than the
 *   package's first release (its oldest CHANGELOG heading) and no newer than
 *   its current version. A package with no CHANGELOG has never been
 *   released, so only `'next'` is valid in it. On a Version PR the CHANGELOG
 *   already holds the version being cut, so that version passes there and
 *   nowhere earlier.
 * - `'next'` needs a pending changeset (an unreleased API ships with one).
 *   On the Version PR every changeset is consumed, so a `'next'` left there
 *   is one the release-time rewrite (`manifest-since.ts --rewrite`, run by
 *   `version-packages`) did not reach.
 * - `'next'` must be written literally (`since: 'next'`) in the package's
 *   `src/manifest*.ts`, the only files the rewrite edits.
 *
 * Usage: bun scripts/check-manifest-since.ts [--json]
 */

import { readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { findManifests, type LoadedManifest } from '../packages/internals/manifest/src'
import {
  compareStable,
  countSinceSentinels,
  manifestSourceFiles,
  NEXT,
  parseVersion,
  pendingChangesets,
  readReleaseHistory,
  type ReleaseHistory,
  stableBase,
} from './manifest-since'

const REPO_ROOT = resolve(import.meta.dirname, '..')

export interface SinceValue {
  /** Where the value sits, for the message: `api CommandError`, `deprecated MyApi`, `manifest`. */
  where: string
  value: string
}

export interface PackageSince {
  name: string
  /** `packages/<category>/<pkg>`, relative to the repo root. */
  dir: string
  version: string
  values: SinceValue[]
  /** `since: 'next'` literals in the package's `src/manifest*.ts`. */
  sentinelsInSource: number
}

export interface SinceInput {
  packages: PackageSince[]
  history: ReleaseHistory
  pending: string[]
}

export function checkManifestSince({ packages, history, pending }: SinceInput): string[] {
  const findings: string[] = []
  for (const pkg of packages) {
    const own = history.perPackage.get(pkg.dir) ?? []
    const current = stableBase(pkg.version)
    for (const { where, value } of pkg.values) {
      const at = `${pkg.name} ${where}: since '${value}'`
      if (value === NEXT) {
        if (pending.length === 0) {
          findings.push(
            `${at} — no changeset is pending, so nothing will release it. On a Version PR the release-time rewrite (scripts/manifest-since.ts --rewrite) missed it; anywhere else, add the changeset for the change that added the API (bun changeset).`,
          )
        }
        if (pkg.sentinelsInSource === 0) {
          findings.push(
            `${at} — no literal \`since: 'next'\` in ${pkg.dir}/src/manifest*.ts, so version-packages cannot rewrite it. Write the sentinel literally in a manifest file.`,
          )
        }
        continue
      }
      const parsed = parseVersion(value)
      if (!parsed || parsed.pre !== null) {
        findings.push(`${at} — not a stable MAJOR.MINOR.PATCH version. Write 'next' for an unreleased API.`)
        continue
      }
      const first = own[0]
      if (first === undefined) {
        findings.push(`${at} — ${pkg.name} has never been released (no CHANGELOG.md), so nothing in it has shipped. Write 'next'.`)
      } else if (compareStable(value, first) < 0) {
        findings.push(`${at} — predates ${pkg.name}'s first release, ${first}. The earliest an API can have shipped is '${first}'.`)
      } else if (compareStable(value, current) > 0) {
        findings.push(
          `${at} — newer than ${pkg.name}'s version ${pkg.version}, so it has not shipped. The next release is computed by the Version PR; write 'next' and it is filled in there.`,
        )
      } else if (!history.released.has(value)) {
        findings.push(`${at} — no ${value} release exists (none of the package CHANGELOGs has that heading). Use the release that shipped the API.`)
      }
    }
  }
  return findings
}

/**
 * Collect a repo's manifests into the gate's input. `load` is `findManifests`
 * (a dynamic import of each `src/manifest.ts`); a test passes its own for a
 * fixture repo the test runner cannot import from.
 */
export async function readRepoSinceInput(
  root: string,
  load: (root: string) => Promise<LoadedManifest[]> = findManifests,
): Promise<SinceInput> {
  const manifests = await load(root)
  const packages: PackageSince[] = manifests.map(({ path, manifest }) => {
    const pkgDir = dirname(dirname(path))
    const values: SinceValue[] = []
    if (manifest.since) values.push({ where: 'manifest', value: manifest.since })
    for (const entry of manifest.api ?? []) {
      if (entry.since) values.push({ where: `api ${entry.name}`, value: entry.since })
      if (entry.deprecated?.since) values.push({ where: `deprecated ${entry.name}`, value: entry.deprecated.since })
    }
    const sentinelsInSource = manifestSourceFiles(pkgDir).reduce(
      (n, file) => n + countSinceSentinels(readFileSync(file, 'utf8')),
      0,
    )
    const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as { version: string }
    return { name: manifest.name, dir: relative(root, pkgDir), version, values, sentinelsInSource }
  })
  return { packages, history: readReleaseHistory(root), pending: pendingChangesets(root) }
}

if (import.meta.main) {
  const input = await readRepoSinceInput(REPO_ROOT)
  const findings = checkManifestSince(input)
  const checked = input.packages.reduce((n, p) => n + p.values.length, 0)
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ ok: findings.length === 0, checked, findings }, null, 2))
  } else if (findings.length === 0) {
    console.log(`[check-manifest-since] OK — ${checked} since value(s) across ${input.packages.length} manifests.`)
  } else {
    console.error(`[check-manifest-since] ${findings.length} manifest since value(s) are not a release of their package:\n`)
    for (const f of findings) console.error(`  - ${f}`)
    console.error(`\nA new or newly deprecated API takes since: 'next' (see .agents/rules/workflow.md, "Manifest since versions").`)
  }
  process.exit(findings.length === 0 ? 0 : 1)
}
