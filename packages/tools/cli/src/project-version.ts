/**
 * The version a project's `@pyreon/*` packages are on. They are released together under one number and ask each other for exactly
 * that one, so a package that joins later has to come in the same version.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { detectSkew, scanInstalledPyreon } from './info'
import { isLocked } from './package-manager'
import { followsInstall, rangeStart, satisfies } from './range-start'
import { upwards } from './upwards'
import { compareVersions, isVersion } from '@pyreon/version-order'

export interface ProjectVersion {
  /** What goes behind the `@`: `0.59.1`, or a declared range (`^0.59.0`) when nothing is installed yet. */
  version: string
  /** The package it was read from. */
  from: string
  installed: boolean
}

function readJson(path: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

/** The version of `name` in the `node_modules` of `folder` or of a folder above it. */
export function installedVersion(folder: string, name: string): string | null {
  for (const at of upwards(folder)) {
    const version = readJson(join(at, 'node_modules', name, 'package.json'))?.version
    if (typeof version === 'string' && isVersion(version)) return version
  }

  return null
}

/** `undefined`: the project has no `@pyreon/*` package yet, or names it in a way that says no version (`workspace:`, `catalog:`). */
export function projectVersion(cwd: string): ProjectVersion | undefined {
  const core = installedVersion(cwd, '@pyreon/core')
  if (core !== null) return { version: core, from: '@pyreon/core', installed: true }

  return installedBeside(cwd) ?? declared(cwd)
}

/** pnpm links only what a project declares itself: `@pyreon/zero` is there, the core it brings is not. */
function installedBeside(cwd: string): ProjectVersion | undefined {
  for (const at of upwards(cwd)) {
    const { dominant, byVersion } = detectSkew(scanInstalledPyreon(at).filter(({ version }) => isVersion(version)))
    if (dominant !== null) return { version: dominant, from: byVersion[dominant]![0]!, installed: true }
  }

  return undefined
}

/** A dependency whose range and installed version do not say the same. `installed` is null when it is not installed. */
export interface Unsettled {
  name: string
  range: string
  installed: string | null
  /** What brings them together. For npm `afterUpgrade` raises other packages too, so it is only for a version that is behind. */
  step: 'install' | 'afterUpgrade'
}

/** The installed version comes before the first one the range takes: `pyreon upgrade --write` has raised the range. */
function isBehind(range: string, installed: string): boolean {
  const start = rangeStart(range)

  return start !== null && start !== 'installed' && compareVersions(installed, start) < 0
}

/** Two ranges of `package.json` that no one version is in: an install cannot bring them together, only `pyreon upgrade` can. */
export interface Apart {
  step: 'upgrade'
  ranges: readonly [Declared, Declared]
}

interface Declared {
  name: string
  range: string
}

/** The range that starts highest, and one that does not take that version. */
function rangesApart(asked: readonly Declared[]): Apart | undefined {
  const versions = asked.filter(({ range }) => !followsInstall(range))
  const starting = versions.flatMap((of) => {
    const start = rangeStart(of.range)

    return start === null || start === 'installed' ? [] : [{ of, start }]
  })
  if (starting.length === 0) return undefined
  const highest = starting.reduce((max, one) => (compareVersions(one.start, max.start) > 0 ? one : max))
  const other = versions.find(({ range }) => !satisfies(highest.start, range))

  return other && { step: 'upgrade', ranges: [other, highest.of] }
}

/**
 * Why there is no one version to add to: `package.json` asks for another one than the installed (after `pyreon upgrade --write`, or
 * after a change of branch), or it is not installed while a lockfile or the packages beside it have a version that the range alone
 * does not tell. `undefined`: go ahead.
 */
export function waitsForInstall(cwd: string): Unsettled | Apart | undefined {
  const asked = rangesOf(cwd).map(([name, range]): Unsettled => {
    const installed = installedVersion(cwd, name)

    return { name, range, installed, step: installed !== null && isBehind(range, installed) ? 'afterUpgrade' : 'install' }
  })
  const isInstalled = asked.some(({ installed }) => installed !== null)
  const isFirstInstall = !isInstalled && !isLocked(cwd)
  const missing = isFirstInstall || hasNoFolder(cwd) ? undefined : asked.find(({ installed }) => installed === null)
  const unsettled = otherThanInstalled(asked) ?? missing

  return unsettled && isInstalled ? (rangesApart(asked) ?? unsettled) : unsettled
}

/** One that is behind comes first: `npm install` stops at it (see `NPM` in package-manager.ts). */
function otherThanInstalled(asked: readonly Unsettled[]): Unsettled | undefined {
  const others = asked.filter(({ range, installed }) => installed !== null && !followsInstall(range) && !satisfies(installed, range))

  return others.find(({ step }) => step === 'afterUpgrade') ?? others[0]
}

/** Yarn's Plug'n'Play writes no `node_modules`, so nothing looks installed and no install would change that. */
const hasNoFolder = (cwd: string): boolean => upwards(cwd).some((folder) => existsSync(join(folder, '.pnp.cjs')))

/** The `@pyreon/*` ranges of `package.json` that name a version of the registry, the core first. `workspace:` and `catalog:` do not. */
function rangesOf(cwd: string): [name: string, range: string][] {
  const manifest = readJson(join(cwd, 'package.json'))
  const all = Object.entries({ ...(manifest?.devDependencies as object), ...(manifest?.dependencies as object) })
  const ranges = all.filter(
    (entry): entry is [string, string] => entry[0].startsWith('@pyreon/') && typeof entry[1] === 'string' && rangeStart(entry[1]) !== null,
  )

  return ranges.sort(([a], [b]) => Number(b === '@pyreon/core') - Number(a === '@pyreon/core'))
}

/**
 * The range decides only while nothing has a version yet: no install and no lockfile. The new package and the others are then
 * resolved together. With a lockfile the others keep the version in it, so `pyreon add` asks for the install first.
 */
function declared(cwd: string): ProjectVersion | undefined {
  const [first] = rangesOf(cwd)

  return first && { version: first[1], from: first[0], installed: false }
}
