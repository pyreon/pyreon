/**
 * What `pyreon upgrade` reads in a `package.json`, and what it writes into it. Nothing here prints or changes a file.
 */
import { readFileSync } from 'node:fs'
import { compareVersions } from '@pyreon/version-order'
import { installedVersion } from './project-version'
import { followsInstall, rangeStart } from './range-start'

export interface UpgradeChange {
  name: string
  /** Current declared range, e.g. `^0.30.0`. */
  from: string
  /** New declared range in the form of `from`, e.g. `^0.37.0`; `0.37.0` with --exact. */
  to: string
}

/** A change, and where it is written. */
export interface PlacedChange extends UpgradeChange {
  /** From the folder of the run: `package.json`, `apps/web/package.json`, `pnpm-workspace.yaml`. */
  file: string
  /** The catalog it is an entry of. `default` is the one without a name. */
  catalog?: string
}

const VERSION_RE = /^\d+\.\d+\.\d+(?:[-+].*)?$/

/** Strip a leading range operator (`^`/`~`/`>=`/`=`) to bare `x.y.z`. */
export function cleanVersion(range: string): string | null {
  // A forward scan, not `/\d+\.\d+\.\d+(?:[-+][\w.]+)?/`: an unanchored regex retries
  // from every digit, which is quadratic on a long run of digits. Same result: the
  // first `x.y.z` and its `-pre`/`+build` suffix.
  const isDigit = (c: number) => c >= 48 && c <= 57
  const isWord = (c: number) =>
    isDigit(c) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 46
  // `0.61.0-next-20261124` is one version: a prerelease can have a dash of its own.
  const isInSuffix = (c: number) => isWord(c) || c === 45
  const digitsEnd = (i: number) => {
    while (i < range.length && isDigit(range.charCodeAt(i))) i++
    return i
  }
  for (let start = 0; start < range.length; start++) {
    if (!isDigit(range.charCodeAt(start)) || (start > 0 && isDigit(range.charCodeAt(start - 1)))) continue
    let i = digitsEnd(start)
    let ok = true
    for (let part = 0; part < 2 && ok; part++) {
      if (range.charCodeAt(i) !== 46 || !isDigit(range.charCodeAt(i + 1))) ok = false
      else i = digitsEnd(i + 1)
    }
    if (!ok) continue
    const sep = range.charCodeAt(i)
    if ((sep === 45 || sep === 43) && i + 1 < range.length && isWord(range.charCodeAt(i + 1))) {
      i++
      while (i < range.length && isInSuffix(range.charCodeAt(i))) i++
    }

    return range.slice(start, i)
  }

  return null
}

/**
 * Resolve the alignment target. Explicit `--to` wins (must be a bare version);
 * otherwise the HIGHEST version seen across declared ranges + installed
 * packages (align laggards up). Returns null when nothing is resolvable.
 */
export function resolveTarget(versions: string[], explicit?: string): string | null {
  if (explicit) {
    const cleaned = cleanVersion(explicit)
    return cleaned && VERSION_RE.test(cleaned) ? cleaned : null
  }
  const cleaned = versions.map(cleanVersion).filter((v): v is string => v !== null)
  if (cleaned.length === 0) return null

  return cleaned.reduce((max, v) => (compareVersions(v, max) > 0 ? v : max))
}

/** A pin: one whole version, as in `0.59.1`, `=0.59.1` or `v0.59.1`. */
const PIN = /^[=v\s]*\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/

/** `target` in the form `range` has: a pin stays a pin and `~` stays `~`. Every other range becomes `^`. */
function inFormOf(range: string, target: string): string {
  const text = range.trim()
  if (PIN.test(text)) return target

  return `${text.startsWith('~') ? '~' : '^'}${target}`
}

/**
 * Compute which declared `@pyreon/*` deps need rewriting to reach `target`.
 * Skips deps already at the target; each keeps its form, unless `exact` pins them all.
 */
export function computeUpgradePlan(
  declared: Record<string, string>,
  target: string,
  exact: boolean,
): UpgradeChange[] {
  const changes: UpgradeChange[] = []
  for (const [name, range] of Object.entries(declared)) {
    if (!name.startsWith('@pyreon/')) continue
    // Leave non-version specifiers (workspace:, link:, file:, git, npm:alias) alone, and what takes any version (`latest`, `*`).
    if (rangeStart(range) === null || followsInstall(range)) continue
    const want = exact ? target : inFormOf(range, target)
    if (range === want) continue
    changes.push({ name, from: range, to: want })
  }

  return changes.sort((a, b) => a.name.localeCompare(b.name))
}

/** Apply changes to a parsed package.json object (deps + devDeps). Returns a new object. */
export function rewriteDeps(
  pkg: Record<string, unknown>,
  changes: UpgradeChange[],
): Record<string, unknown> {
  const byName = new Map(changes.map((c) => [c.name, c.to]))
  const next = { ...pkg }
  for (const field of ['dependencies', 'devDependencies'] as const) {
    const deps = pkg[field]
    if (!deps || typeof deps !== 'object') continue
    const updated: Record<string, unknown> = {}
    for (const [name, range] of Object.entries(deps as Record<string, unknown>)) {
      updated[name] = byName.get(name) ?? range
    }
    next[field] = updated
  }

  return next
}

export function readJson(path: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

export const OTHER_FIELDS = ['peerDependencies', 'optionalDependencies'] as const

/** The `@pyreon/*` ranges in these fields of a `package.json`. */
export function rangesIn(pkg: Record<string, unknown> | null, fields: readonly string[]): Record<string, string> {
  const declared: Record<string, string> = {}
  for (const field of fields) {
    const deps = pkg?.[field]
    if (deps && typeof deps === 'object') {
      for (const [name, range] of Object.entries(deps as Record<string, unknown>)) {
        if (name.startsWith('@pyreon/') && typeof range === 'string') declared[name] = range
      }
    }
  }

  return declared
}

/** Those the command raises. */
export const collectDeclared = (pkg: Record<string, unknown> | null): Record<string, string> => rangesIn(pkg, ['dependencies', 'devDependencies'])

/** `catalog:next` names the catalog `next`, `catalog:` the one without a name. `null`: the range is written out. */
export const catalogOf = (range: string): string | null => (range.startsWith('catalog:') ? range.slice('catalog:'.length).trim() || 'default' : null)

export const isCatalog = (range: string): boolean => catalogOf(range) !== null

export const usesCatalog = (pkg: Record<string, unknown> | null): boolean =>
  Object.values(rangesIn(pkg, ['dependencies', 'devDependencies', ...OTHER_FIELDS])).some(isCatalog)

/** The version each `@pyreon/*` dependency of the package in `folder` is on at least; without those that name none. */
export function startsOf(declared: Record<string, string>, folder?: string): string[] {
  return Object.entries(declared).flatMap(([name, range]) => {
    const start = rangeStart(range)

    return (start === 'installed' ? folder !== undefined && installedVersion(folder, name) : start) || []
  })
}

/** The lowest declared `@pyreon/*` version — where the upgrade starts from. `folder` is where to look for the version of `latest`. */
export function lowestDeclared(declared: Record<string, string>, folder?: string): string | null {
  const vs = startsOf(declared, folder)
  if (vs.length === 0) return null
  return vs.reduce((min, v) => (compareVersions(v, min) < 0 ? v : min))
}
