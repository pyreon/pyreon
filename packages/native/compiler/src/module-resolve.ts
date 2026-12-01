/**
 * Resolving an import of an APP module to the file it names — shared by every pass that reads a sibling module
 * (`module-index.ts`, `inline-hooks.ts`, `imported-module-state.ts`, `swift-reserved-rename.ts`).
 *
 * An app module is named two ways: relatively (`./Panel`, `../shared/models`) or through the path aliases the app's
 * `tsconfig.json` / `jsconfig.json` declares (`compilerOptions.paths` + `baseUrl`, `extends` followed), such as
 * `@/components/Panel`. Both resolve to the same file, so both must reach every cross-file pass: an alias that only
 * some passes understood made the same import lower in one place and vanish in another.
 *
 * The alias table is read once per READER: `readModule` is the function a run reads files with (a build's module
 * index, one `inlineCustomHooks` call), and the parsed configs are cached in a `WeakMap` keyed by it, so they live
 * exactly as long as that run's reader. A run that reads the filesystem makes its own reader (`freshDiskReader`), never
 * a module-level one, so nothing here outlives a build.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

export type ReadModule = (absolutePath: string) => string | undefined

export const isRelative = (spec: string): boolean => spec === '.' || spec === '..' || spec.startsWith('./') || spec.startsWith('../')

const MODULE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js', '/index.jsx']
const CONFIG_NAMES = ['tsconfig.json', 'jsconfig.json']
const MAX_EXTENDS_DEPTH = 8

/** A reader of the filesystem as written, new per call: the alias cache keyed by it dies with the run that made it. */
export function freshDiskReader(): ReadModule {
  return (path) => {
    if (!existsSync(path)) return undefined
    try {
      return readFileSync(path, 'utf8')
    } catch {
      // A directory (`./components` resolves to its index), or a file that cannot be read: not a module source.
      return undefined
    }
  }
}

/** A spelling that only an app's own alias uses (`@/x`, `~/x`, `#x`): an app module even when no config maps it. */
const looksLikeAppAlias = (spec: string): boolean => /^(?:@\/|~\/?|#)/.test(spec)

/** The module at `base` (a path without or with an extension), with its source; `undefined` when none is readable. */
function moduleAt(base: string, readModule: ReadModule): { path: string; source: string } | undefined {
  for (const candidate of [base, ...MODULE_EXTENSIONS.map((e) => base + e)]) {
    if (/\.(c|m)?[jt]sx?$/.test(candidate) || candidate !== base) {
      const source = readModule(candidate)
      if (source !== undefined) return { path: candidate, source }
    }
  }

  return undefined
}

/**
 * The module `spec` names from the file at `fromFile`, with its source: a relative specifier, or a path alias of the
 * config that governs `fromFile`. `undefined` for a package import, or when no file is found.
 */
export function resolveModule(fromFile: string, spec: string, readModule: ReadModule): { path: string; source: string } | undefined {
  if (isRelative(spec)) return moduleAt(resolve(dirname(fromFile), spec), readModule)
  if (isAbsolute(spec)) return undefined
  const aliases = aliasesFor(fromFile, readModule)

  return aliases === undefined ? undefined : aliasTarget(spec, aliases, readModule)
}

/**
 * The app file an alias resolves to. Only a file of the app itself counts: under the directory of the config that
 * governs the importing file, and not in `node_modules`. A workspace package a monorepo maps through `paths`
 * (`"@acme/ui": ["../ui/src"]`) stays a package import, exactly as before aliases were read.
 */
function aliasTarget(spec: string, aliases: Aliases, readModule: ReadModule): { path: string; source: string } | undefined {
  for (const base of aliasCandidates(spec, aliases)) {
    const found = moduleAt(base, readModule)
    if (found !== undefined && isAppFile(found.path, aliases.root)) return found
  }

  return undefined
}

function isAppFile(path: string, root: string): boolean {
  const rel = relative(root, path)

  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel) && !rel.split(/[\\/]/).includes('node_modules')
}

/**
 * Whether `spec` names an app module, found or not: a relative specifier, or one matching a `paths` pattern of the
 * config governing `fromFile`, or spelled the way only app aliases are (`@/`, `~/`, `#`). A package import
 * (`@pyreon/core`, `react`) is not, unless an alias claims it. A bare
 * `baseUrl` resolution counts only when it finds a file (a `baseUrl` of `.` does not turn `react` into an app module).
 */
export function isAppImport(fromFile: string, spec: string, readModule: ReadModule): boolean {
  if (isRelative(spec) || looksLikeAppAlias(spec)) return true
  const aliases = aliasesFor(fromFile, readModule)
  if (aliases === undefined) return false
  if (aliasTarget(spec, aliases, readModule) !== undefined) return true
  // A `paths` pattern that claims the specifier but finds no file at all: an app alias that is broken, named as such.
  const claimed = aliases.patterns.some((p) => matchPattern(p.pattern, spec) !== undefined)

  return claimed && aliasCandidates(spec, aliases).every((base) => moduleAt(base, readModule) === undefined)
}

/** One `paths` entry: the pattern and its targets, absolute (`*` kept for substitution). */
interface PathPattern {
  readonly pattern: string
  readonly targets: readonly string[]
}

/** The aliases a config declares, with `extends` folded in. */
interface Aliases {
  readonly baseUrl: string | undefined
  readonly patterns: readonly PathPattern[]
  /** The directory of the config governing the importing file: the app's own files are under it. */
  readonly root: string
}

/** Per reader: directory → the config file governing it; config file → its folded aliases. */
interface AliasCache {
  readonly configFor: Map<string, string | null>
  readonly aliases: Map<string, Aliases | null>
}

const caches = new WeakMap<ReadModule, AliasCache>()

function cacheOf(readModule: ReadModule): AliasCache {
  let cache = caches.get(readModule)
  if (cache === undefined) caches.set(readModule, (cache = { configFor: new Map(), aliases: new Map() }))

  return cache
}

/** The aliases of the nearest `tsconfig.json` / `jsconfig.json` above `fromFile`; `undefined` without one. */
function aliasesFor(fromFile: string, readModule: ReadModule): Aliases | undefined {
  const cache = cacheOf(readModule)
  const config = nearestConfig(dirname(resolve(fromFile)), readModule, cache)
  if (config === undefined) return undefined
  let aliases = cache.aliases.get(config)
  if (aliases === undefined) {
    const folded = readAliases(config, readModule, 0)
    aliases = folded === undefined || (folded.baseUrl === undefined && folded.patterns.length === 0) ? null : { ...folded, root: dirname(config) }
    cache.aliases.set(config, aliases)
  }

  return aliases ?? undefined
}

function nearestConfig(dir: string, readModule: ReadModule, cache: AliasCache): string | undefined {
  const visited: string[] = []
  let found: string | undefined
  for (let at = dir; ; at = dirname(at)) {
    const cached = cache.configFor.get(at)
    if (cached !== undefined) {
      found = cached ?? undefined
      break
    }
    visited.push(at)
    found = CONFIG_NAMES.map((n) => join(at, n)).find((p) => readModule(p) !== undefined)
    if (found !== undefined || dirname(at) === at || at.split(/[\\/]/).includes('node_modules')) break
  }
  for (const at of visited) cache.configFor.set(at, found ?? null)

  return found
}

/** A config's `baseUrl` and `paths`, its own over its `extends` chain's (each relative to the config declaring it). */
function readAliases(configPath: string, readModule: ReadModule, depth: number): Omit<Aliases, 'root'> | undefined {
  const raw = readModule(configPath)
  const json = raw === undefined ? undefined : parseJsonc(raw)
  if (json === undefined || depth > MAX_EXTENDS_DEPTH) return undefined
  const dir = dirname(configPath)
  const parents = (Array.isArray(json.extends) ? json.extends : json.extends === undefined ? [] : [json.extends])
    .filter((e): e is string => typeof e === 'string')
    .map((e) => extendedConfig(dir, e, readModule))
    .filter((p): p is string => p !== undefined)
    .map((p) => readAliases(p, readModule, depth + 1))
  // Later `extends` entries override earlier ones, and the config itself overrides them all.
  let inherited: Omit<Aliases, 'root'> = { baseUrl: undefined, patterns: [] }
  for (const parent of parents) if (parent !== undefined) inherited = { baseUrl: parent.baseUrl ?? inherited.baseUrl, patterns: parent.patterns.length > 0 ? parent.patterns : inherited.patterns }
  const options = (json.compilerOptions ?? {}) as { baseUrl?: unknown; paths?: unknown }
  const baseUrl = typeof options.baseUrl === 'string' ? resolve(dir, options.baseUrl) : inherited.baseUrl
  if (options.paths === null || typeof options.paths !== 'object') return { baseUrl, patterns: inherited.patterns }
  // `paths` targets are relative to `baseUrl` when one is set, else to the config that declares them.
  const root = typeof options.baseUrl === 'string' ? baseUrl! : dir
  const patterns = Object.entries(options.paths as Record<string, unknown>)
    .filter((e): e is [string, string[]] => Array.isArray(e[1]))
    .map(([pattern, targets]) => ({ pattern, targets: targets.filter((t) => typeof t === 'string').map((t) => resolve(root, t)) }))

  return { baseUrl, patterns }
}

/** The file an `extends` entry names: relative / absolute, or a package's config under a `node_modules` above `dir`. */
function extendedConfig(dir: string, spec: string, readModule: ReadModule): string | undefined {
  const candidates = (base: string): string[] => (base.endsWith('.json') ? [base] : [`${base}.json`, join(base, 'tsconfig.json'), base])
  if (isRelative(spec) || isAbsolute(spec)) return candidates(resolve(dir, spec)).find((p) => readModule(p) !== undefined)
  for (let at = dir; ; at = dirname(at)) {
    const found = candidates(join(at, 'node_modules', spec)).find((p) => readModule(p) !== undefined)
    if (found !== undefined || dirname(at) === at) return found
  }
}

/** The bases `spec` may resolve to: the most specific matching `paths` pattern's targets, then `baseUrl`. */
function aliasCandidates(spec: string, aliases: Aliases): string[] {
  let best: { pattern: PathPattern; star: string; prefix: number } | undefined
  for (const p of aliases.patterns) {
    const star = matchPattern(p.pattern, spec)
    if (star === undefined) continue
    const prefix = p.pattern.indexOf('*') === -1 ? Number.POSITIVE_INFINITY : p.pattern.indexOf('*')
    if (best === undefined || prefix > best.prefix) best = { pattern: p, star, prefix }
  }
  const out = best === undefined ? [] : best.pattern.targets.map((t) => t.replace('*', best!.star))
  if (aliases.baseUrl !== undefined) out.push(resolve(aliases.baseUrl, spec))

  return out
}

/** What `*` captures when `spec` matches `pattern` (`''` for an exact pattern); `undefined` when it does not match. */
function matchPattern(pattern: string, spec: string): string | undefined {
  const star = pattern.indexOf('*')
  if (star === -1) return pattern === spec ? '' : undefined
  const prefix = pattern.slice(0, star)
  const suffix = pattern.slice(star + 1)
  if (spec.length < prefix.length + suffix.length || !spec.startsWith(prefix) || !spec.endsWith(suffix)) return undefined

  return spec.slice(prefix.length, spec.length - suffix.length)
}

/** A `tsconfig.json` (JSON with comments and trailing commas); `undefined` when it does not parse. */
export function parseJsonc(text: string): Record<string, unknown> | undefined {
  let out = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]!
    if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j + 1
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end === -1 ? text.length : end + 2
    } else {
      out += c
      i++
    }
  }
  try {
    const parsed: unknown = JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'))

    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}
