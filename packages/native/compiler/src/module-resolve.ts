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

/** Whether the spelling of `spec` alone says that it is a module of the app: relative, or an alias that only an app has (`@/x`, `~/x`, `#x`), also when no config maps it. */
export const looksLikeAppModule = (spec: string): boolean => isRelative(spec) || /^(?:@\/|~\/?|#)/.test(spec)

/** What TypeScript lets an import call a file by: `./bus.js` is `bus.ts` where there is no `bus.js`. */
const WRITTEN_AS: Readonly<Record<string, readonly string[]>> = { '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] }

function sourcesFor(base: string): string[] {
  const written = /\.[cm]?jsx?$/.exec(base)?.[0]

  return written === undefined ? [] : WRITTEN_AS[written]!.map((e) => base.slice(0, -written.length) + e)
}

/** The module at `base` (a path without or with an extension), with its source; `undefined` when none is readable. */
function moduleAt(base: string, readModule: ReadModule): { path: string; source: string } | undefined {
  for (const candidate of [base, ...sourcesFor(base), ...MODULE_EXTENSIONS.map((e) => base + e)]) {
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

/** The `.json` file `spec` names from the file at `fromFile`, relative or through a path alias of the app, with its text. */
export function resolveJson(fromFile: string, spec: string, readModule: ReadModule): { path: string; source: string } | undefined {
  if (!spec.endsWith('.json') || isAbsolute(spec)) return undefined
  const aliases = isRelative(spec) ? undefined : aliasesFor(fromFile, readModule)
  const paths = isRelative(spec) ? [resolve(dirname(fromFile), spec)] : aliases === undefined ? [] : aliasCandidates(spec, aliases)
  for (const path of paths) {
    const source = readModule(path)
    if (source !== undefined) return { path, source }
  }

  return undefined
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
  if (looksLikeAppModule(spec)) return true
  const aliases = aliasesFor(fromFile, readModule)
  if (aliases === undefined) return false
  if (aliasTarget(spec, aliases, readModule) !== undefined) return true
  // A `paths` pattern that claims the specifier but finds no file at all: an app alias that is broken, named as such.
  const claimed = aliases.patterns.some((p) => matchPattern(p.pattern, spec) !== undefined)

  return claimed && aliasCandidates(spec, aliases).every((base) => moduleAt(base, readModule) === undefined)
}

/**
 * Whether `source` may import an app module: some specifier spelled after `from` / `import` in its TEXT is one
 * (`isApp`). A superset read without a parse (a spelling inside a comment or a string counts too), so a cross-file pass
 * skips a file with only package imports (`@pyreon/primitives`) at the cost of a regex, exactly as it skipped a file
 * without a relative import before aliases were read. A relative specifier answers before any config is read.
 */
export function mayImportAppModule(source: string, isApp: (spec: string) => boolean): boolean {
  const specs = new Set<string>()
  for (const m of source.matchAll(/\b(?:from|import)\s*(['"])([^'"\n]+)\1/g)) specs.add(m[2]!)
  if ([...specs].some(looksLikeAppModule)) return true

  return [...specs].some(isApp)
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
  const file = resolve(fromFile)
  const config = nearestConfig(dirname(file), readModule, cache)
  if (config === undefined) return undefined
  let aliases = cache.aliases.get(config)
  if (aliases === undefined) {
    aliases = foldedAliases(config, readModule) ?? null
    cache.aliases.set(config, aliases)
  }
  if (aliases !== null) return aliases

  return referencedAliases(config, file, readModule, cache)
}

/** A config's aliases, `paths` targets resolved the way TypeScript does; `null` when it declares none. */
function foldedAliases(config: string, readModule: ReadModule): Aliases | null {
  const folded = readAliases(config, readModule, 0)
  if (folded === undefined || (folded.baseUrl === undefined && folded.paths === undefined)) return null
  // TypeScript resolves `paths` against the EFFECTIVE `baseUrl` (own or inherited, from the config that declares it);
  // only without one against the directory of the config that declares `paths`.
  const base = folded.baseUrl ?? folded.paths?.dir ?? dirname(config)
  const patterns = (folded.paths?.entries ?? []).map(([pattern, targets]) => ({ pattern, targets: targets.map((t) => resolve(base, t)) }))

  return { baseUrl: folded.baseUrl, patterns, root: dirname(config) }
}

/**
 * A solution-style config (Vite's default: `tsconfig.json` with `"files": []` and `references` to `tsconfig.app.json` /
 * `tsconfig.node.json`) declares no aliases itself: the aliases are those of the referenced config whose `include`
 * covers the file (a reference without `include` covers everything), the first such in reference order.
 */
function referencedAliases(config: string, file: string, readModule: ReadModule, cache: AliasCache): Aliases | undefined {
  const raw = readModule(config)
  const json = raw === undefined ? undefined : parseJsonc(raw)
  const refs = Array.isArray(json?.references) ? (json.references as unknown[]) : []
  for (const ref of refs) {
    const path = (ref as { path?: unknown } | null)?.path
    if (typeof path !== 'string') continue
    const target = [resolve(dirname(config), path), join(resolve(dirname(config), path), 'tsconfig.json')].find((p) => p.endsWith('.json') && readModule(p) !== undefined)
    if (target === undefined || !includes(target, file, readModule)) continue
    let aliases = cache.aliases.get(target)
    if (aliases === undefined) cache.aliases.set(target, (aliases = foldedAliases(target, readModule)))
    if (aliases !== null) return aliases
  }

  return undefined
}

/** Whether `config`'s `include` (directories or files, globs read up to their first wildcard) covers `file`. */
function includes(config: string, file: string, readModule: ReadModule): boolean {
  const json = parseJsonc(readModule(config) ?? '')
  const include = Array.isArray(json?.include) ? (json.include as unknown[]).filter((i): i is string => typeof i === 'string') : undefined
  if (include === undefined) return true

  return include.some((pattern) => {
    const prefix = resolve(dirname(config), pattern.split(/[*?{]/)[0]!.replace(/\/$/, '') || '.')
    const rel = relative(prefix, file)

    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
  })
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
/** What one config chain declares: `baseUrl` (resolved) and the raw `paths` with the directory of the config declaring them. */
interface RawAliases {
  readonly baseUrl: string | undefined
  readonly paths: { readonly entries: readonly [string, readonly string[]][]; readonly dir: string } | undefined
}

/** A config's `baseUrl` and `paths`, its own over its `extends` chain's (later `extends` entries win). */
function readAliases(configPath: string, readModule: ReadModule, depth: number): RawAliases | undefined {
  const raw = readModule(configPath)
  const json = raw === undefined ? undefined : parseJsonc(raw)
  if (json === undefined || depth > MAX_EXTENDS_DEPTH) return undefined
  const dir = dirname(configPath)
  const parents = (Array.isArray(json.extends) ? json.extends : json.extends === undefined ? [] : [json.extends])
    .filter((e): e is string => typeof e === 'string')
    .map((e) => extendedConfig(dir, e, readModule))
    .filter((p): p is string => p !== undefined)
    .map((p) => readAliases(p, readModule, depth + 1))
  let inherited: RawAliases = { baseUrl: undefined, paths: undefined }
  for (const parent of parents) if (parent !== undefined) inherited = { baseUrl: parent.baseUrl ?? inherited.baseUrl, paths: parent.paths ?? inherited.paths }
  const options = (json.compilerOptions ?? {}) as { baseUrl?: unknown; paths?: unknown }
  const baseUrl = typeof options.baseUrl === 'string' ? resolve(dir, options.baseUrl) : inherited.baseUrl
  if (options.paths === null || typeof options.paths !== 'object') return { baseUrl, paths: inherited.paths }
  const entries = Object.entries(options.paths as Record<string, unknown>)
    .filter((e): e is [string, unknown[]] => Array.isArray(e[1]))
    .map(([pattern, targets]) => [pattern, targets.filter((t): t is string => typeof t === 'string')] as [string, string[]])

  return { baseUrl, paths: { entries, dir } }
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
  // A matching `paths` pattern decides alone: TypeScript does not fall back to `baseUrl` when its targets find nothing.
  if (best !== undefined) return best.pattern.targets.map((t) => substituteStar(t, best!.star))

  return aliases.baseUrl === undefined ? [] : [resolve(aliases.baseUrl, spec)]
}

/** A `paths` target with its one `*` (TypeScript allows at most one) replaced by what the pattern captured. */
function substituteStar(target: string, captured: string): string {
  const star = target.indexOf('*')

  return star === -1 ? target : target.slice(0, star) + captured + target.slice(star + 1)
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
