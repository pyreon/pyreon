/**
 * Singleton sentinel — fail-loud detection of duplicate framework instances.
 *
 * ## The bug class this catches
 *
 * Bundlers can produce TWO module instances of the same `@pyreon/*` package when
 * consumers reach it via different resolution paths (Vite's bare-vs-entry
 * resolver divergence, sub-dep version mismatches, workspace + npm-published
 * mixes). Each instance has its own module-level state, so producers and
 * consumers can land on DIFFERENT copies and silently break framework
 * contracts: `runWithHooks` sets `_current` on instance A, `onMount` reads it
 * from instance B (null) → warning storm + invariant violations.
 *
 * ## How it works
 *
 * Every `@pyreon/*` package with module-level state calls `registerSingleton`
 * at the top of its `src/index.ts`. The first call records a marker on
 * globalThis; a second call with a DIFFERENT location triggers detection —
 * `'throw'` (default), `'warn'` (log and continue), or `'silent'` (escape hatch
 * for browser extensions, micro-frontends and nested SSR harnesses that
 * legitimately dual-load). Controlled by the `PYREON_SINGLE_INSTANCE` env var.
 *
 * ## HMR-aware
 *
 * Vite's HMR re-evaluates modules, producing the same path with different query
 * params (`?v=`, `?t=`, `?import`). The location is normalized before comparing,
 * so a re-eval is allowed and only a genuinely different location trips.
 *
 * Deliberately has NO defensive try/catch: `globalThis` + `Symbol.for` + `Map`
 * are universal, and swallowing here would only hide real sentinel bugs.
 */

interface SingletonMarker {
  /** Package name, e.g. `'@pyreon/reactivity'`. */
  pkg: string
  /** Semver string from package.json. */
  version: string
  /** Path-normalized module location (query string stripped). */
  location: string
}

interface SentinelState {
  markers: Map<string, SingletonMarker>
  /**
   * Refcount of active "silent opt-out" scopes (see `withSilent`). When > 0,
   * `getDetectionMode()` returns `'silent'` regardless of the env var.
   *
   * A refcount rather than env-var set/restore because the latter is race-prone:
   * under concurrent `Promise.all` of N opt-out scopes the second captured
   * `prev=silent` from the first and its `finally` restored to `silent`, leaking
   * the silence past both scopes.
   */
  silentDepth: number
  /**
   * Packages allowed ONE more module location (`allowSecondCopyOfRegistered`),
   * mapped to that location once it registers (`null` until then).
   */
  secondCopy?: Map<string, string | null>
  /** What a later copy of a package gave for a name that `_keepServerGlobal` holds. */
  offers?: Map<string, unknown>
}

/** The location of a module that has none. */
const UNKNOWN = '<unknown>'

const SENTINEL_KEY = Symbol.for('pyreon/singleton-sentinel-state')

function getSentinelState(): SentinelState {
  const host = globalThis as Record<symbol, unknown>
  const existing = host[SENTINEL_KEY] as SentinelState | undefined
  if (existing) {
    // Earlier versions of the sentinel had no `silentDepth` field. Defensive
    // backfill so a mixed-version graph (e.g. one of the packages bundled an
    // older sentinel via a stale lockfile entry) doesn't NaN-arithmetic.
    if (typeof existing.silentDepth !== 'number') existing.silentDepth = 0
    return existing
  }
  const state: SentinelState = { markers: new Map(), silentDepth: 0 }
  host[SENTINEL_KEY] = state
  return state
}

type DetectionMode = 'throw' | 'warn' | 'silent'

function getDetectionMode(): DetectionMode {
  // Refcount opt-out wins (used by zero's ssrLoadModuleQuiet,
  // ssg-plugin.ts, and vite-plugin's rocketstyle-collapse to scope
  // legitimate dual-load windows without env-var mutation).
  if (getSentinelState().silentDepth > 0) return 'silent'
  // Cast through unknown — @pyreon/reactivity's env type only declares NODE_ENV;
  // PYREON_SINGLE_INSTANCE is a runtime-only override.
  const env =
    typeof process !== 'undefined' && process.env
      ? (process.env as unknown as Record<string, string | undefined>).PYREON_SINGLE_INSTANCE
      : undefined
  if (env === 'warn' || env === 'silent') return env
  return 'throw'
}

/**
 * Strip Vite's HMR query parameters from a module URL.
 *
 * Vite's HMR re-eval produces the same path with one of these suffixes:
 *   - `?v=<timestamp>` — version cache-bust
 *   - `?t=<timestamp>` — HMR timestamp
 *   - `?import` — import-analysis marker
 *
 * Normalizing the location lets the sentinel recognize an HMR re-eval (same
 * source file, different query) as a legitimate re-registration rather than a
 * genuine dual-instance load.
 */
function normalizeLocation(url: string): string {
  // Some runtimes don't provide a usable `import.meta.url` — Cloudflare workerd
  // (and certain bundlers) pass `undefined`. The sentinel must NEVER crash module
  // init over it: a bare `url.indexOf` here once took down every @pyreon-based
  // Worker at startup. Without a real location the sentinel just can't
  // distinguish a dual-instance from an HMR re-eval (same placeholder → treated
  // as a re-eval → allowed), which is the safe failure mode.
  if (typeof url !== 'string' || url.length === 0) return UNKNOWN
  const queryIdx = url.indexOf('?')
  return queryIdx === -1 ? url : url.slice(0, queryIdx)
}

function formatError(pkg: string, existing: SingletonMarker, current: SingletonMarker): string {
  const core =
    `[Pyreon] Multiple instances of ${pkg} detected — this breaks reactivity/lifecycle/context contracts.\n` +
    `  A: ${existing.location} (v${existing.version})\n` +
    `  B: ${current.location} (v${current.version})\n` +
    `Run 'pyreon doctor --only check-dedup'. PYREON_SINGLE_INSTANCE=warn|silent overrides.`
  // The full remediation guide ships in DEV only — the strings were ~1KB of
  // every production bundle for a message users act on at dev time; prod keeps
  // the compact core (both locations + versions + the doctor pointer).
  if (process.env.NODE_ENV !== 'production') {
    return (
      core +
      `\n\nLikely causes:\n` +
      `  1. Sub-dependency pinned an older @pyreon/* version → npm/bun hoisted two copies.\n` +
      `  2. Your bundler's resolver loaded the package via two different paths (Vite's [bare] vs [package entry] resolvers).\n` +
      `  3. A workspace + npm-published mix (monorepo importing both).\n\n` +
      `Fix:\n` +
      `  Vite:    @pyreon/vite-plugin injects resolve.dedupe automatically. If you have a custom Vite config, ensure resolve.dedupe includes ['@pyreon/*'].\n` +
      `  Webpack: Use resolve.alias to force a single resolution path.\n` +
      `  npm:     Check 'npm ls @pyreon/*' for version conflicts.\n` +
      `  bun:     Check 'bun pm ls' for version conflicts.\n\n` +
      `PYREON_SINGLE_INSTANCE=warn demotes to a warning (NOT recommended); PYREON_SINGLE_INSTANCE=silent disables detection (browser extensions / micro-frontends only).`
    )
  }
  return core
}

/**
 * Register a singleton sentinel for a `@pyreon/*` package.
 *
 * Called once at the top of every framework package's `src/index.ts`. The first
 * call registers a marker; subsequent calls with the SAME normalized location
 * are treated as HMR re-evals (silently allowed); calls with a DIFFERENT
 * location trigger detection per `PYREON_SINGLE_INSTANCE`.
 *
 * @param pkg - Package name (e.g. `'@pyreon/reactivity'`).
 * @param version - Semver from the package's package.json. Used for diagnostics.
 * @param location - `import.meta.url` of the calling module. Normalized to strip
 *   Vite's HMR query params before comparison.
 *
 * @example
 * // In @pyreon/reactivity/src/index.ts:
 * import { registerSingleton } from './singleton-sentinel'
 * registerSingleton('@pyreon/reactivity', '0.21.3', import.meta.url)
 */
export function registerSingleton(pkg: string, version: string, location: string): void {
  const state = getSentinelState()
  const marker: SingletonMarker = {
    pkg,
    version,
    location: normalizeLocation(location),
  }
  const existing = state.markers.get(pkg)
  if (!existing) {
    state.markers.set(pkg, marker)
    return
  }
  // Same normalized location → HMR re-eval / vi.resetModules() → allow silently.
  // Different location → genuine dual-instance → trigger detection.
  if (existing.location === marker.location) return
  // The one second copy allowed for a package this process had loaded when
  // `allowSecondCopyOfRegistered` ran (a dev server's module graph next to the
  // config process, or an SSG build's SSR bundle next to the build process).
  // Bound to the first other location; a third still trips. NOT behind the
  // NODE_ENV gate: `vite build` runs with NODE_ENV=production, and the SSG
  // prerender (and the SSR bundle's own copy of this function) must honour the
  // allowance there.
  const second = state.secondCopy?.get(pkg)
  if (second === null) {
    state.secondCopy!.set(pkg, marker.location)
    return
  }
  if (second === marker.location) return
  const mode = getDetectionMode()
  if (mode === 'silent') return
  const message = formatError(pkg, existing, marker)
  if (mode === 'warn') {
    // Intentionally NOT __DEV__-guarded. `PYREON_SINGLE_INSTANCE=warn` is the
    // explicit user opt-in to keep getting the diagnostic in production
    // (typically during a migration where they need their app to load + visibly
    // know reactivity is broken). Tree-shaking this away would defeat the
    // whole point of the `warn` escape hatch.
    // oxlint-disable-next-line no-console
    // pyreon-lint-disable-next-line pyreon/dev-guard-warnings
    console.error(message)
    return
  }
  throw new Error(message)
}

/** Why the server renderer `pkg` does not load. `second`: `undefined` for an older version that did not say where it is. */
function secondServer(pkg: string, second?: SingletonMarker): Error {
  getSentinelState().offers?.clear()
  const lines = [getSentinelState().markers.get(pkg), second]
    .filter((copy) => copy !== undefined)
    .map((copy) => `  ${copy.location} (v${copy.version})\n`)

  return new Error(
    `[Pyreon] A second copy of ${pkg} was loaded in this process.\n${lines.join('')}` +
      `One process runs one Pyreon server, whatever PYREON_SINGLE_INSTANCE says. Start each server in a process of its own, ` +
      `or give them one copy of ${pkg}, in the bundle or in node_modules ('pyreon doctor --only check-dedup' lists the copies).`,
  )
}

/** Development and tests load the same module again on purpose. Without NODE_ENV it is a server. */
const reloadsModules = (): boolean => process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test'

/**
 * `registerSingleton` for the server renderer, of which a process holds one
 * copy: the request functions of all copies have the same names on
 * `globalThis`. So `PYREON_SINGLE_INSTANCE` does not apply to it on a server.
 *
 * - Another location is a second copy, and so is one without a location (Workers).
 * - The same location (two servers in one file) is one in production. Without
 *   NODE_ENV it is allowed: `bun --hot` loads the same file again.
 * - A build tool may load the copy it expects: `allowSecondCopyOfRegistered`, `withSilent`.
 *
 * A function of its own, because `registerSingleton` is in every browser bundle.
 *
 * @internal
 */
export function _registerServerCopy(pkg: string, version: string, location: string): void {
  const state = getSentinelState()
  const first = state.markers.get(pkg)
  const marker: SingletonMarker = { pkg, version, location: normalizeLocation(location) }
  const allowed = state.secondCopy?.get(pkg)
  const isExpected = first === undefined || allowed === null || allowed === marker.location || state.silentDepth > 0
  const isReload =
    first?.location === marker.location && marker.location !== UNKNOWN && process.env.NODE_ENV !== 'production'
  if (!isExpected && !isReload && !reloadsModules()) throw secondServer(pkg, marker)
  registerSingleton(pkg, version, location)
}

/**
 * Set `globalThis[key]` for the one server renderer `pkg` of this process. A
 * version that does not know `_registerServerCopy` would take the name over;
 * on a server it fails to load instead, at its first assignment. A copy that
 * was allowed replaces the value, because it comes through here.
 *
 * `isHot`: read for every rule or store access. A getter costs some 30 ns there,
 * so it is a read-only value, and the error is the one of the runtime.
 *
 * @internal
 */
export function _setServerGlobal(pkg: string, key: string | symbol, value: unknown, isHot = false): void {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    enumerable: true,
    ...(isHot || reloadsModules()
      ? { value, writable: reloadsModules() }
      : {
          get: () => value,
          set() {
            throw secondServer(pkg)
          },
        }),
  })
}

/**
 * Hold `globalThis[key]`, a name that another package sets for the server
 * renderer (the styler, the store), for the copy of that package which belongs
 * to this renderer: the first one that sets it, now or later. The packages of
 * another server load before its renderer does, so what they give is only put
 * aside. It counts once that renderer is allowed and comes through here itself;
 * a refused one leaves nothing behind.
 *
 * @internal
 */
export function _keepServerGlobal(key: string): void {
  if (reloadsModules()) return
  const offers = (getSentinelState().offers ??= new Map())
  const current = Object.getOwnPropertyDescriptor(globalThis, key)
  let isOwn = offers.has(key) || (current !== undefined && current.get === undefined)
  let value: unknown = offers.has(key) ? offers.get(key) : (globalThis as Record<string, unknown>)[key]
  offers.delete(key)
  Object.defineProperty(globalThis, key, {
    configurable: true,
    enumerable: true,
    get: () => value,
    set(next: unknown) {
      if (isOwn) offers.set(key, next)
      else value = next
      isOwn = true
    },
  })
}

/**
 * Test-only: reset the sentinel state. Tests that legitimately simulate dual-
 * loading (the dual-instance-reproducer package, etc.) need to clear markers
 * between test cases.
 *
 * @internal
 */
/**
 * Allow every package registered SO FAR exactly one more module location.
 *
 * For a dev server: the process that loaded the Vite config already holds one
 * copy of whatever `@pyreon/*` packages the config imported (the lib build),
 * and the SSR module graph evaluates a second copy (the source) for the app.
 * For an SSG build: the build process holds what `vite.config.ts` and a
 * `content.config.ts` loaded, and the freshly built SSR bundle carries its own
 * copy (in its entry or in a lazy chunk a page reaches while it renders).
 * That pair is expected; a third location of the same package, or a second
 * copy of a package the process had not loaded, is a real duplicate and still
 * trips detection.
 *
 * Call it once the config is loaded (zero's `configureServer`), or right
 * before importing a freshly built bundle (zero's SSG prerender). A package
 * already allowed keeps its slot, unless `rebind` is set: then the slot is
 * re-armed for the NEXT new location, for a process that imports a new bundle
 * per build (programmatic builds, `vite build --watch`), where the previous
 * build's copy is no longer the one in use.
 */
export function allowSecondCopyOfRegistered(options?: { rebind?: boolean }): void {
  const state = getSentinelState()
  if (!state.secondCopy) state.secondCopy = new Map()
  for (const pkg of state.markers.keys()) {
    if (options?.rebind === true || !state.secondCopy.has(pkg)) state.secondCopy.set(pkg, null)
  }
}

export function _resetSentinel(): void {
  const host = globalThis as Record<symbol, unknown>
  delete host[SENTINEL_KEY]
}

/**
 * Scope-style opt-out from sentinel detection — for legitimate dual-load
 * scenarios where two genuinely-different module locations of the same
 * `@pyreon/*` package must coexist briefly without throwing. Use ONLY for the
 * documented patterns: `@pyreon/zero` SSG and dev SSR, and
 * `@pyreon/vite-plugin`'s rocketstyle-collapse nested SSR resolver.
 *
 * Refcount-based, so concurrent scopes overlap correctly and it is
 * order-independent — unlike the env-var capture/restore dance it replaced,
 * which leaked `silent` permanently under `Promise.all`.
 *
 * @example
 * await withSilent(async () => server.ssrLoadModule(specifier))
 */
export async function withSilent<T>(fn: () => Promise<T> | T): Promise<T> {
  const state = getSentinelState()
  state.silentDepth += 1
  try {
    return await fn()
  } finally {
    state.silentDepth -= 1
    // defensive: matched inc/dec in try/finally can't go negative — unreachable.
    /* v8 ignore next */
    if (state.silentDepth < 0) state.silentDepth = 0
  }
}

/**
 * Synchronous variant of `withSilent` for code paths that can't `await` (e.g.
 * module-load-time registration inside a custom test harness). Prefer
 * `withSilent` whenever the work is async.
 *
 * @example
 * withSilentSync(() => {
 *   registerSingleton('@pyreon/X', '1.0.0', someLocation)
 * })
 */
export function withSilentSync<T>(fn: () => T): T {
  const state = getSentinelState()
  state.silentDepth += 1
  try {
    return fn()
  } finally {
    state.silentDepth -= 1
    // defensive: matched inc/dec in try/finally can't go negative — unreachable.
    /* v8 ignore next */
    if (state.silentDepth < 0) state.silentDepth = 0
  }
}
