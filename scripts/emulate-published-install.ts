/**
 * Install a workspace package into a consumer's `node_modules` AS PUBLISHED.
 *
 * `scripts/publish.ts` rewrites a manifest before packing: the `bun` export
 * condition is stripped (so `@pyreon/x/ui` resolves to `lib/`), and `src` is
 * dropped from `files` for a package that builds to `lib/`. A test that runs a
 * tool from the workspace sees neither, so a shipped file importing
 * `../../src/ui` worked here and failed in every install (`loom build`, and
 * `atlas build` until it was caught).
 *
 * This applies the same rewrite (the same functions publish.ts calls), packs
 * with `npm pack` (npm decides what `files` ships, exactly as on publish),
 * and extracts the tarball to `target`. The package's own dependencies are
 * not re-installed: `target/node_modules` links to the workspace package's
 * isolated `node_modules`, which holds what its manifest declares.
 */
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { publishedRange } from './publish-ranges'
import { readPreState, type PreState } from './release-channel'
import { packageBuildsToLib, stripBunCondition, stripSrcFromFiles } from './strip-bun-condition'

const DEP_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const

/** What decides how an internal edge is published: the changesets `fixed` group and the pre-mode state. */
export interface ReleaseContext {
  fixedGroup: ReadonlySet<string>
  pre: PreState | null
}

let releaseContext: ReleaseContext | undefined

/** This checkout's release context, read once (the same two files publish.ts reads). */
function readReleaseContext(): ReleaseContext {
  if (releaseContext) return releaseContext
  const root = join(import.meta.dirname, '..')
  const config = JSON.parse(readFileSync(join(root, '.changeset', 'config.json'), 'utf8')) as {
    fixed?: string[][]
  }
  releaseContext = { fixedGroup: new Set(config.fixed?.[0] ?? []), pre: readPreState(root) }

  return releaseContext
}

/**
 * The manifest `scripts/publish.ts` publishes: `bun` condition stripped, `src`
 * dropped from `files` for a package that builds to `lib/`, and, when
 * `versions` is given, every `workspace:` range resolved by the function
 * publish.ts resolves it with (`publishedRange`: `workspace:^` → `^X.Y.Z`,
 * `workspace:*` → `X.Y.Z`, and an exact pin between two fixed-group members
 * in a release candidate). `release` defaults to this checkout's state.
 */
export function publishedManifest(
  manifest: Record<string, unknown> & Parameters<typeof packageBuildsToLib>[0],
  versions?: ReadonlyMap<string, string>,
  release: ReleaseContext = readReleaseContext(),
): Record<string, unknown> {
  const published: Record<string, unknown> = {
    ...manifest,
    ...(manifest.exports ? { exports: stripBunCondition(manifest.exports) } : {}),
    ...(Array.isArray(manifest.files) && packageBuildsToLib(manifest)
      ? { files: stripSrcFromFiles(manifest.files) }
      : {}),
  }
  if (!versions) return published
  for (const field of DEP_FIELDS) {
    const deps = manifest[field] as Record<string, string> | undefined
    if (!deps) continue
    const resolved: Record<string, string> = {}
    for (const [name, range] of Object.entries(deps)) {
      if (!range.startsWith('workspace:')) {
        resolved[name] = range
        continue
      }
      const version = versions.get(name)
      if (!version) {
        throw new Error(
          `[Pyreon] ${String(manifest['name'])}: no workspace version for ${name} (${range})`,
        )
      }
      resolved[name] = publishedRange(range, version, {
        field,
        lockstep: release.fixedGroup.has(String(manifest['name'])) && release.fixedGroup.has(name),
        pre: release.pre,
      })
    }
    published[field] = resolved
  }

  return published
}

/**
 * Pack `pkgDir` exactly as it would be published (see `publishedManifest`)
 * into `destination` and return the tarball's path. `npm pack` decides what
 * `files` ships, as on publish.
 */
export function packPublished(
  pkgDir: string,
  destination: string,
  versions?: ReadonlyMap<string, string>,
): string {
  const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as Record<
    string,
    unknown
  > &
    Parameters<typeof packageBuildsToLib>[0]
  const work = mkdtempSync(join(tmpdir(), 'pyreon-publish-'))
  try {
    const stage = join(work, 'stage')
    cpSync(pkgDir, stage, {
      recursive: true,
      filter: (src) => !src.includes(`${sep}node_modules`) && !src.endsWith(`${sep}.cache`),
    })
    writeFileSync(
      join(stage, 'package.json'),
      JSON.stringify(publishedManifest(manifest, versions), null, 2),
    )
    const out = join(work, 'out')
    mkdirSync(out)
    execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', out], {
      cwd: stage,
      stdio: 'ignore',
    })
    const tarball = readdirSync(out).find((f) => f.endsWith('.tgz'))
    if (!tarball) {
      throw new Error(
        `[Pyreon] emulate-published-install: npm pack produced no tarball for ${pkgDir}`,
      )
    }
    mkdirSync(destination, { recursive: true })
    const target = join(destination, tarball)
    cpSync(join(out, tarball), target)

    return target
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

export function installPublished(pkgDir: string, target: string): void {
  const work = mkdtempSync(join(tmpdir(), 'pyreon-published-'))
  try {
    const tarball = packPublished(pkgDir, work)
    mkdirSync(target, { recursive: true })
    execFileSync('tar', ['-xzf', tarball, '-C', target, '--strip-components=1'])
    symlinkSync(join(pkgDir, 'node_modules'), join(target, 'node_modules'), 'dir')
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// CLI: `bun scripts/emulate-published-install.ts <package dir> <target dir>`.
// Package tests call it as a subprocess (a package's typecheck cannot reach
// into `scripts/`).
if (import.meta.main) {
  const [pkgDir, target] = process.argv.slice(2)
  if (!pkgDir || !target) {
    console.error('usage: bun scripts/emulate-published-install.ts <package dir> <target dir>')
    process.exit(1)
  }
  installPublished(pkgDir, target)
}
