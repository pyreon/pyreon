/**
 * Shared infrastructure for SSR/ISR/SSG build hooks.
 *
 * SSG (`ssg-plugin.ts`) and SSR/ISR (`ssr-plugin.ts`) both need to:
 *
 *   1. Materialize a synthetic SSR entry to disk (because Rolldown's
 *      `rollupOptions.input` doesn't resolve `\0`-prefixed virtual ids
 *      at the entry-resolution stage — see SSG plugin notes).
 *   2. Run a programmatic Vite `build()` against that entry with the
 *      same plugin chain the outer build uses.
 *   3. Gate against infinite recursion via an env-flag — the inner
 *      sub-build loads the same vite config + plugin chain, so without
 *      a flag the outer hook would re-trigger inside the inner build.
 *
 * Factoring these three pieces into ONE module eliminates the drift
 * risk where SSG and SSR could independently evolve their env-flag
 * cleanup / entry-write / build-config recipes and diverge. The shared
 * helpers are the single source of truth; the per-mode plugins
 * (`ssg-plugin.ts`, `ssr-plugin.ts`) only own their mode-specific
 * post-render work (manifest emission, adapter dispatch, etc.).
 *
 * NOT a public API surface — exported via `_internal` on each plugin
 * for unit-test access, never re-exported from `@pyreon/zero/server`.
 */

import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { applyDocumentAttrs } from '@pyreon/head/ssr'
import type { PyreonPluginOptions } from '@pyreon/vite-plugin'
import type { BuildOptions, Plugin, PluginOption, ResolvedConfig, UserConfig } from 'vite'
import { _enterInnerBuild, _exitInnerBuild } from './build-flags'
import { innerPyreonOptions, outerTold } from './inner-pyreon-options'
import { isRoutePath } from './route-path'

/**
 * zero's optional native peers — every `peerDependenciesMeta[*].optional`
 * entry in zero's package.json (locked by `ssr-build-optional-peers.test.ts`).
 * zero imports each one only lazily (`await import('sharp')`), so the server
 * must start without it.
 *
 * The node SSR sub-build always keeps them EXTERNAL. Vite externalizes a
 * dependency only when it resolves from the app root; inside a workspace (or
 * any layout where the peer resolves only from zero's own `node_modules`)
 * zero is linked, so Vite BUNDLES the peer. Rolldown can then place a shared
 * runtime helper (`__exportAll`) in the peer's chunk, the entry imports that
 * chunk statically, and the native module evaluates at startup — crashing
 * on a missing binary. External, the lazy import stays a lazy runtime
 * `import('sharp')`, exactly what an npm consumer of zero gets: present →
 * loaded on first use, absent → only that feature fails.
 *
 * A self-contained build bundles every other package and keeps these external
 * too. Edge builds (`noExternal: true`, webworker) are left as they are: a worker
 * cannot load a native addon either way.
 */
export const OPTIONAL_NATIVE_PEERS: readonly string[] = ['sharp']
import type { AdapterCapabilities, ZeroConfig } from './types'

/**
 * The kind of synthetic entry to render. SSG needs a full per-path
 * renderer (the existing ~250-LOC template in `ssg-plugin.ts`); SSR/ISR
 * needs the canonical 6-line `createServer({ routes, routeMiddleware,
 * apiRoutes })` shape that consumer apps write by hand. Both pull from
 * the same `virtual:zero/*` modules so the inner-build plugin chain
 * resolves identically.
 */
export type SsrEntryKind = 'ssg' | 'ssr' | 'isr'

export interface RenderSsrEntryOptions {
  kind: SsrEntryKind
  /**
   * Locale list baked into the SSG entry so the per-locale 404 walker
   * (PR K) can detect which RouteRecord serves which locale at
   * module-eval time. Empty array for non-SSG kinds.
   */
  locales: readonly string[]
}

/**
 * Generate the synthetic SSR entry source for a build mode.
 *
 * For `kind: 'ssg'` this delegates to `renderSsgEntrySource` (defined
 * in `ssg-plugin.ts` and forwarded here at registration time — see
 * `_registerSsgEntryRenderer` below). The dependency direction keeps
 * the SSG-specific renderer co-located with its closeBundle wiring.
 *
 * For `kind: 'ssr' | 'isr'` this emits the canonical entry that mirrors
 * what users hand-write in `src/entry-server.ts`:
 *
 *   import { routes } from "virtual:zero/routes"
 *   import { routeMiddleware } from "virtual:zero/route-middleware"
 *   import { apiRoutes } from "virtual:zero/api-routes"
 *   import { createServer } from "@pyreon/zero/server"
 *
 *   export default createServer({ routes, routeMiddleware, apiRoutes })
 *
 * `createServer` handles the mode dispatch internally via
 * `wireRenderMode(config.mode, baseHandler, config)` — so the same
 * synthetic entry works for both `'ssr'` and `'isr'`. The runtime
 * decides which wrapper applies.
 *
 * The synthetic entry deliberately does NOT carry user-authored
 * middleware (`securityHeaders()`, `cacheMiddleware()`, custom ssr
 * mode overrides). Consumers who need those write their own
 * `src/entry-server.ts` and the SSR plugin's `existsSync` precondition
 * picks that file up instead of generating a synthetic one.
 */
export function renderSsrEntrySource(options: RenderSsrEntryOptions): string {
  if (options.kind === 'ssg') {
    if (!_ssgEntryRenderer) {
      throw new Error(
        '[Pyreon] SSG entry renderer not registered. Import ssg-plugin before calling renderSsrEntrySource({ kind: "ssg" }).',
      )
    }

    return _ssgEntryRenderer(options.locales)
  }
  // SSR / ISR: canonical createServer body. Same module shape as
  // `examples/fixtures/ssr-showcase/src/entry-server.ts`.
  return `import { routes } from "virtual:zero/routes"
import { routeMiddleware } from "virtual:zero/route-middleware"
import { apiRoutes } from "virtual:zero/api-routes"
import { createServer } from "@pyreon/zero/server"

export default createServer({ routes, routeMiddleware, apiRoutes })
`
}

/**
 * Dependency-inversion hook: `ssg-plugin.ts` registers its
 * locale-aware renderer here at module load (so SSG-shaped imports
 * don't transitively pull the SSR plugin and vice-versa). Mirrors
 * the `_setDefaultChromeLayout` pattern in `@pyreon/router`'s
 * `match.ts`.
 */
type SsgEntryRenderer = (locales: readonly string[]) => string
let _ssgEntryRenderer: SsgEntryRenderer | null = null

/**
 * Wire the SSG entry renderer into the shared dispatcher. Called once
 * from `ssg-plugin.ts` at module load.
 *
 * @internal
 */
export function _registerSsgEntryRenderer(renderer: SsgEntryRenderer): void {
  _ssgEntryRenderer = renderer
}

/** The outer build's plugin lists — see `BuildSsrBundleOptions.outerPlugins`. */
export interface OuterPlugins {
  /** `resolved.plugins` from `configResolved`: the whole chain. */
  resolved: readonly Plugin[]
  /** `userViteConfig.plugins` from a `config` hook: the raw user option. */
  declared: PluginOption | undefined
  /**
   * `this.environment` of the outer hook that launches the sub-build. Tells
   * whether the outer build ran on the same Vite copy as the sub-build (see
   * `isForeignViteEnvironment`); missing counts as a foreign copy.
   */
  environment?: unknown
}

export interface BuildSsrBundleOptions {
  /** Project root — passed to Vite as `root`. */
  root: string
  /** Absolute path to the synthetic entry file on disk. */
  entryPath: string
  /** Output directory for the inner SSR sub-build. */
  outDir: string
  /** Output filename (e.g. `entry-server.js`). */
  outputFilename: string
  /**
   * Env-var name used to gate the outer-plugin hook from re-triggering
   * inside the inner build. Per-mode flag namespaces eliminate the
   * cross-mode flag-leak failure class.
   */
  envFlag: string
  /** Original user config — forwarded to the recursively-loaded plugin chain. */
  userConfig: ZeroConfig
  /**
   * The OUTER (client) build's `build.assetsInlineLimit`, captured from the
   * plugin's `configResolved` hook. The inner build runs with `configFile:
   * false` (it must NOT re-load + re-run the user's whole vite.config), so
   * without this it falls back to Vite's 4 KB default — meaning a `<= 4 KB`
   * asset the client build emitted as a hashed file gets inlined as a `data:`
   * URI in the SSR/SSG-rendered HTML. The two builds then disagree on the
   * `<img src>` of every small image: an avoidable hydration mismatch (client
   * expects `/assets/x-HASH.png`, SSR baked `data:image/...`). Threading the
   * outer value keeps asset emission identical across the two builds.
   * `undefined` → the inner build keeps Vite's default (no behaviour change
   * for apps that don't set it).
   */
  /**
   * The OUTER (client) build's resolved `base` URL. Without forwarding
   * this to the inner SSR build, the inner build defaults to `/` and
   * any SSR-rendered asset URL constructed from `__ZERO_BASE__` (e.g.
   * `<img src={`${__ZERO_BASE__}brand/logo.svg`} />` in user components)
   * gets BAKED into the prerendered HTML with the wrong prefix. The
   * client-side hydration then renders the correct prefix and triggers
   * a hydration mismatch — OR users see 404s on initial load before the
   * client patches the DOM.
   *
   * Pre-fix the configResolved-sync of `__ZERO_BASE__` in vite-plugin.ts
   * only worked for the OUTER build; the inner build's `resolvedConfig.base`
   * was always `/` because `configFile: false` doesn't replay the outer
   * vite.config.ts and the inner `build({...})` call didn't receive
   * `base`. Captured from the outer's `configResolved` and threaded
   * here so both builds agree on the asset prefix.
   */
  base?: string
  /**
   * The OUTER build's `mode`, `envDir` and `envPrefix`: which `.env` files
   * there are and what `import.meta.env` and `publicEnv()` have from them, the
   * same in the server's bundle as in the browser's.
   */
  env?: Pick<ResolvedConfig, 'mode' | 'envDir' | 'envPrefix'> | undefined
  assetsInlineLimit?: BuildOptions['assetsInlineLimit']
  /** The OUTER build's `build.assetsDir` — same URL-consistency rationale. */
  assetsDir?: string | undefined
  /**
   * The OUTER build's resolved `build.cssTarget` and `build.cssMinify`, and
   * the user's raw `css` option. A stylesheet imported with `?url` is emitted
   * by BOTH builds and its URL is baked into the server-rendered HTML, so the
   * two builds must produce byte-identical CSS or the hashes differ and the
   * page links a file that was never written (the docs site's every page lost
   * its stylesheet). The inner build's `target: 'esnext'` would otherwise
   * become its `cssTarget` (no lowering of nesting, `oklch()`, …), and
   * `configFile: false` drops the user's `css` block.
   */
  cssTarget?: BuildOptions['cssTarget']
  cssMinify?: BuildOptions['cssMinify']
  css?: UserConfig['css']
  /**
   * The OUTER build's plugins, from which the USER plugins are forwarded into
   * the inner SSR sub-build so non-zero plugins (`@pyreon/zero-content`'s
   * `content()`, custom Vite plugins, etc.) can still resolve their virtual
   * modules + transform their file types inside the SSG path enumeration +
   * per-page render passes.
   *
   * Pre-fix the inner build's plugin chain was hardcoded to
   * `[pyreon(), zeroPlugin()]`. The SSG plugin's `getStaticPaths`
   * enumeration evaluates the user's route files in the inner SSR
   * module graph; if any route imports a virtual module from a user
   * plugin (e.g. `virtual:zero-content/collections`), or imports a
   * file type the user plugin transforms (e.g. `.md` for
   * `@pyreon/zero-content`), Rolldown couldn't resolve it and the
   * build failed with `Cannot assign to this expression` for `.md`
   * files or `Failed to resolve import` for virtual ids.
   *
   * Both lists are needed: `resolved` (the `configResolved` chain) is the
   * WHOLE chain, Vite's internal plugins included; `declared` (the raw
   * `plugins` option a `config` hook sees) says which of those objects the
   * user supplied. See `pickUserPlugins`.
   *
   * Excluded from the forwarded set: the zero + pyreon plugins, which the
   * inner build's own `[pyreon(), zeroPlugin()]` array adds back. Adding
   * them twice would double-register hooks and crash with duplicate-
   * virtual-module errors.
   */
  outerPlugins?: OuterPlugins
  /**
   * Build for an EDGE runtime (Vercel Edge, Netlify Edge / Deno) instead of
   * Node: `ssr.target: 'webworker'` with every dependency bundled, and every
   * Node builtin resolved to a stub (see `edgeNodeBuiltinsPlugin`) so the
   * output contains no `node:*` import at all.
   */
  edge?: boolean
  /**
   * Bundle the npm packages of a Node server too, for a host that gets the
   * output folder and no `node_modules` (`AdapterCapabilities.selfContained`).
   * `OPTIONAL_NATIVE_PEERS`, Vite and Node's builtins stay imports.
   */
  selfContained?: boolean
  /** The export conditions of the runtime, see `runtimeConditions`. Node's when left out. */
  conditions?: readonly string[] | undefined
  /** Where a self-contained build says what is not in the bundle: this build's own logger shows errors only. */
  warn?: (message: string) => void
  /**
   * Extra compile-time constants for the server bundle, merged into its
   * `define`. The SSR post-step passes `__ZERO_CLIENT_PRELOAD__` (the
   * client-start modulepreload sets read from the client manifest, #4371).
   */
  define?: Record<string, string>
}

/**
 * Construct the inner sub-build's `build` options. Pure + exported so the
 * config can be asserted without spawning a real Vite build. `target: 'esnext'`
 * and the `format: 'es'` / `external: [/^node:/]` rollup output are
 * deliberately SSR-runtime-fixed (NOT inherited from the user), whereas the
 * asset-emission settings (`assetsInlineLimit`, `assetsDir`, `cssTarget`,
 * `cssMinify`) ARE inherited so the rendered HTML's asset URLs match the client.
 *
 * `external: [/^node:/]` keeps Node builtins unbundled. The SSR handler depends
 * on them (`node:async_hooks` for `runWithRequestContext`, `node:fs` for the
 * template fallback); they resolve natively on Node/Bun (node/vercel/netlify
 * adapters) AND on Cloudflare workerd — but workerd ONLY resolves `node:*` with
 * the `nodejs_compat` flag, which the create-zero cloudflare scaffold provides
 * (`wrangler.toml: compatibility_flags = ["nodejs_compat"]`). Without it the
 * worker fails to start at module-eval. See the cloudflareAdapter JSDoc.
 */
export function buildInnerBuildOptions(options: BuildSsrBundleOptions): BuildOptions {
  const build: BuildOptions = {
    ssr: options.entryPath,
    outDir: options.outDir,
    emptyOutDir: true,
    target: 'esnext',
    rollupOptions: {
      input: options.entryPath,
      output: {
        format: 'es',
        entryFileNames: options.outputFilename,
        // An `.mjs` entry is chosen so Node loads it as ESM whatever the
        // project's `package.json` says. Its chunks must follow, or every
        // chunk import prints MODULE_TYPELESS_PACKAGE_JSON and tells the user
        // to edit their own root manifest because of zero's temp bundle.
        ...(options.outputFilename.endsWith('.mjs')
          ? { chunkFileNames: `${options.assetsDir ?? 'assets'}/[name]-[hash].mjs` }
          : {}),
      },
      // The edge bundle must be self-contained — no externals at all.
      ...(options.edge ? {} : { external: [/^node:/] }),
    },
  }
  if (options.assetsInlineLimit !== undefined) build.assetsInlineLimit = options.assetsInlineLimit
  if (options.assetsDir !== undefined) build.assetsDir = options.assetsDir
  if (options.cssTarget !== undefined) build.cssTarget = options.cssTarget
  if (options.cssMinify !== undefined) build.cssMinify = options.cssMinify

  return build
}

/**
 * Flatten a Vite `plugins` option the way Vite does (nested arrays, promises,
 * falsy entries dropped) into the set of plugin OBJECTS the user supplied.
 * Called from a `config` hook, where `userViteConfig.plugins` is still the
 * raw option — the same objects Vite later puts in `resolved.plugins`.
 */
export async function collectUserPluginObjects(plugins: PluginOption | undefined): Promise<Set<object>> {
  const out = new Set<object>()
  const visit = async (option: PluginOption | undefined): Promise<void> => {
    const value = await option
    if (!value) return
    if (Array.isArray(value)) {
      for (const item of value) await visit(item)
      return
    }
    out.add(value)
  }
  await visit(plugins)

  return out
}

/**
 * The plugins the inner SSR sub-build may forward: the entries of the outer
 * RESOLVED chain that the user supplied, in resolved order.
 *
 * `resolved.plugins` alone is NOT that list — it is the whole chain, Vite's
 * own internal plugins included (`vite:css`, `builtin:vite-resolve`,
 * `native:manifest-compatible`, …). Forwarding it ran every internal plugin
 * TWICE in the inner build (once from the inner `build()`'s own chain, once
 * forwarded). Under vite 8.4 the manifest pair always runs: the first
 * `native:manifest-compatible` deletes the manifest asset (`build.manifest`
 * is off in the sub-build) and the second reads `bundle[outPath].type` on
 * `undefined` — every `zero build` in ssr/isr/ssg mode crashed (#4892).
 * Intersecting with the user's own plugin objects drops the internals by
 * identity, and also drops a user plugin Vite filtered out (`apply: 'serve'`).
 *
 * `foreignVite` (see `isForeignViteEnvironment`): the outer build ran on a
 * different Vite copy than the sub-build will, so each picked plugin goes
 * through `withFreshHookObjects` (#4926). With one Vite the plugins are
 * forwarded as they are.
 */
export function pickUserPlugins(
  resolvedPlugins: readonly Plugin[],
  userPluginObjects: ReadonlySet<object>,
  foreignVite: boolean,
): Plugin[] {
  const picked = resolvedPlugins.filter((p) => userPluginObjects.has(p))

  return foreignVite ? picked.map(withFreshHookObjects) : picked
}

/** The parts of the `vite` module `isForeignViteEnvironment` compares against. */
interface ViteEnvironmentClasses {
  BuildEnvironment: abstract new (...args: never[]) => unknown
  DevEnvironment: abstract new (...args: never[]) => unknown
}

/**
 * Whether the outer build ran on a different Vite copy than `vite` (the copy
 * `@pyreon/zero` resolves, which runs the sub-build). `environment` is the
 * `this.environment` of the outer hook that launches the sub-build: an
 * instance of the OUTER Vite's environment class. Classes are per module
 * copy, so `instanceof` against this copy's classes tells the two apart even
 * when both copies have the same version. A missing environment counts as
 * foreign: copying the hooks is the variant that cannot crash.
 */
export function isForeignViteEnvironment(environment: unknown, vite: ViteEnvironmentClasses): boolean {
  return !(environment instanceof vite.BuildEnvironment || environment instanceof vite.DevEnvironment)
}

/**
 * The plugin keys Vite wraps per environment — `ROLLUP_HOOKS` in vite's
 * `node.js` chunk, the keys `wrapEnvironmentPlugin` passes to
 * `wrapHookObject`. Only these can carry a hook object another Vite copy
 * wrapped; any other property (`api`, user data) is never touched.
 *
 * A hand copy: `vite-wrapped-hook-keys.test.ts` compares it with the installed
 * Vite's list, so a Vite that wraps a new key fails that test.
 */
export const WRAPPED_HOOK_KEYS: ReadonlySet<string> = new Set([
  'options',
  'buildStart',
  'buildEnd',
  'renderStart',
  'renderError',
  'renderChunk',
  'writeBundle',
  'generateBundle',
  'banner',
  'footer',
  'augmentChunkHash',
  'outputOptions',
  'resolveFileUrl',
  'intro',
  'outro',
  'closeBundle',
  'closeWatcher',
  'load',
  'moduleParsed',
  'watchChange',
  'resolveDynamicImport',
  'resolveId',
  'transform',
  'onLog',
])

/** An object-form plugin hook (`{ handler, filter?, order? }`). */
interface HookObject {
  handler: unknown
  filter?: unknown
  order?: unknown
}

function isHookObject(value: unknown): value is HookObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && 'handler' in value
}

/**
 * A forwarded plugin whose object-form hooks (`transform: { filter, handler }`)
 * are NEW objects, so the inner `build()` never touches the hook objects the
 * outer build already wrapped. Used only when the outer build ran on a
 * FOREIGN Vite copy (`pickUserPlugins`).
 *
 * When Vite builds, it wraps each object-form hook and redefines the ORIGINAL
 * hook object's `filter` and `order` as accessors, remembering the object in
 * a module-level `WeakMap` (`wrapHookObject` in vite's `node.js` chunk). A
 * key the hook did not declare becomes a NON-CONFIGURABLE accessor. The map
 * stops the same Vite module from redefining it, but a SECOND Vite copy has
 * its own map: when the app's Vite ran the client build and the copy
 * `@pyreon/zero` resolves ran this sub-build, the second wrap threw
 * `TypeError: Cannot redefine property: filter` (or `order`) and `zero build`
 * failed in the SSR step (#4926).
 *
 * Copying the hook, with `filter` / `order` READ through any accessors, gives
 * the inner build a plain object carrying the values the user declared,
 * whichever Vite copy runs it. Only the keys in `WRAPPED_HOOK_KEYS` are
 * copied. A plugin with no such hook object is forwarded as is, identity
 * kept. The cost, foreign copy only: a `filter` the plugin assigns to its
 * ORIGINAL hook object after this point does not reach the copy.
 */
export function withFreshHookObjects(plugin: Plugin): Plugin {
  const hooks = Object.entries(plugin).filter(
    (entry): entry is [string, HookObject] => WRAPPED_HOOK_KEYS.has(entry[0]) && isHookObject(entry[1]),
  )
  if (hooks.length === 0) return plugin

  const copy: Plugin = Object.create(
    Object.getPrototypeOf(plugin) as object | null,
    Object.getOwnPropertyDescriptors(plugin),
  )
  for (const [key, hook] of hooks) {
    const fresh: HookObject = { ...hook, handler: hook.handler }
    if (hook.filter !== undefined) fresh.filter = hook.filter
    if (hook.order !== undefined) fresh.order = hook.order
    Object.defineProperty(copy, key, {
      value: fresh,
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }

  return copy
}

const EDGE_BUILTIN_PREFIX = '\0pyreon-edge-builtin:'

/**
 * Resolve every Node builtin (`node:fs`, bare `fs`, …) in the EDGE sub-build
 * to a generated stub, so the emitted bundle contains no `node:*` import.
 *
 *  - `async_hooks` bridges to `globalThis.AsyncLocalStorage`. The platform
 *    wrapper each edge adapter writes (outside the bundle) installs that
 *    global from the one Node API every supported edge runtime provides —
 *    Vercel Edge, Netlify Edge and Deno all ship `node:async_hooks` — so the
 *    request-scoped context `@pyreon/runtime-server` needs keeps working.
 *  - every other builtin exports its real member NAMES (read from the Node
 *    running the build, so named imports resolve) as functions that throw a
 *    `[Pyreon]` error when called. Code that only IMPORTS `node:fs` —
 *    `readBuiltTemplate`'s fallback, a node-only route that is never routed
 *    to the edge — is fine; code that USES it on the edge fails loudly and
 *    names the fix, instead of the bundle failing to load on the platform.
 */
export function edgeNodeBuiltinsPlugin(): Plugin {
  let builtins: Set<string> | undefined
  return {
    name: 'pyreon-zero-edge-node-builtins',
    enforce: 'pre',
    async resolveId(id, importer) {
      // The `/server` barrel also exports the build tooling (Vite plugins,
      // the oxc route parser, sharp pipelines), and a fully-bundled edge
      // server has to resolve every module it reaches. Serve the request-time
      // runtime instead — see `src/edge.ts`.
      if (id === '@pyreon/zero/server') {
        return this.resolve('@pyreon/zero/edge', importer, { skipSelf: true })
      }
      if (!builtins) {
        const { builtinModules } = await import('node:module')
        builtins = new Set(builtinModules)
      }
      const bare = id.startsWith('node:') ? id.slice(5) : id
      if (!id.startsWith('node:') && !builtins.has(bare)) return null

      return EDGE_BUILTIN_PREFIX + bare
    },
    async load(id) {
      if (!id.startsWith(EDGE_BUILTIN_PREFIX)) return null
      const mod = id.slice(EDGE_BUILTIN_PREFIX.length)
      if (mod === 'async_hooks') {
        return `const unavailable = () => { throw new Error("[Pyreon] AsyncLocalStorage is not available on this edge runtime. The zero edge wrapper installs globalThis.AsyncLocalStorage from node:async_hooks; if you import the edge bundle directly, set it first.") }
export class AsyncLocalStorage {
  constructor() {
    const Impl = globalThis.AsyncLocalStorage
    if (typeof Impl !== "function") unavailable()
    return new Impl()
  }
}
export default { AsyncLocalStorage }
`
      }
      let names: string[] = []
      try {
        const real = (await import(/* @vite-ignore */ `node:${mod}`)) as Record<string, unknown>
        names = Object.keys(real).filter((k) => k !== 'default' && /^[A-Za-z_$][\w$]*$/.test(k))
      } catch {
        // Not importable in this Node — a default-only stub is still valid.
      }
      // Keep generated code independent of the requested module/member text.
      // `names` is identifier-filtered above, but diagnostics do not need to
      // carry any request-derived value into executable source.
      const stub =
        '() => { throw new Error("[Pyreon] A Node builtin is not available on the edge runtime. Remove `export const runtime = \'edge\'` from the route that reaches it (it will run on Node), or use a web API instead.") }'

      return [
        ...names.map((n) => `export const ${n} = ${stub}`),
        `export default new Proxy({}, { get: (_t, k) => typeof k === "string" ? (${stub}) : undefined })`,
      ].join('\n')
    },
  }
}

/** The npm package that a file belongs to: the last one in its path. None for `@pyreon/*`, a part of every server bundle. */
function npmPackageOf(file: string): string | undefined {
  const name = /^.*[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(file)?.[1]

  return name && /^@pyreon[\\/]/.test(name) ? undefined : name
}

/**
 * For a Node server bundle that holds its npm packages. An import that a
 * PACKAGE makes and that cannot be bundled stays an import, so it fails when it
 * runs, with the error of the runtime, as if Node loaded the package from
 * `node_modules`. Packages do this on purpose: they try an optional package or a
 * native addon and go on without it. Vite would stop the build. An import of
 * the app itself, or of `@pyreon/*`, that does not resolve still does.
 *
 * Nothing can go on without a STATIC import, so `warn` names it, if its file is
 * in the bundle. That holds for the app's own import of a native package too.
 */
export function bundledPackagesPlugin(warn: (message: string) => void): Plugin {
  // What to say about a file, if the bundle has it.
  const missing = new Map<string, string>()

  return {
    name: 'pyreon-zero-bundled-packages',
    enforce: 'pre',
    async resolveId(id, importer, options) {
      if (!importer || id.startsWith('\0')) return null
      const name = npmPackageOf(importer)
      // The package to install. None for a file, and for a module that a runtime brings, such as `cloudflare:workers`.
      const wanted = /^(?:@[^/]+\/)?[^@./#][^/:]*(?![^/])/.exec(id)?.[0]
      const isStatic = options.kind === 'import-statement'
      if (isStatic && wanted && OPTIONAL_NATIVE_PEERS.includes(wanted)) {
        missing.set(
          `[Pyreon] ${name ? `"${name}"` : 'Your app'} imports "${id}", a native package, which the server bundle cannot have. ` +
            `The server fails where it loads ${importer}. Use a package without native code there.`,
          importer,
        )
      }
      if (!name) return null
      // Vite throws for a path that a package does not export.
      const found = await this.resolve(id, importer, { ...options, skipSelf: true }).catch(() => null)
      if (found && !/\.node$|__vite-optional-peer-dep/.test(found.id)) return found
      if (isStatic) {
        missing.set(
          `[Pyreon] "${name}" imports "${id}", which was not found or is a native addon, so the server bundle does not have it. ` +
            `The server fails where it loads ${importer}.${wanted ? ` Install "${wanted}" if your app uses that part of "${name}".` : ''}`,
          importer,
        )
      }

      return { id, external: true }
    },
    generateBundle(_options, bundle) {
      const files = new Set(Object.values(bundle).flatMap((chunk) => (chunk.type === 'chunk' ? Object.keys(chunk.modules) : [])))
      for (const [message, file] of missing) if (files.has(file)) warn(message)
    },
  }
}

/** How the npm packages get into a server bundle that holds all of them. */
function packagePlugins({ edge, selfContained, warn = console.warn }: BuildSsrBundleOptions): Plugin[] {
  if (edge) return [edgeNodeBuiltinsPlugin()]

  return selfContained ? [bundledPackagesPlugin(warn)] : []
}

/**
 * The export conditions of the runtime that an adapter's server runs in. Not
 * `browser` for a worker: the bundle reaches build code, whose browser builds
 * want WebAssembly packages.
 */
export function runtimeConditions({ conditions, edgeRoutes }: AdapterCapabilities = {}): readonly string[] {
  return conditions ?? (edgeRoutes === 'native' ? ['workerd', 'worker'] : ['node'])
}

/**
 * Which npm packages the server bundle holds, beside `@pyreon/*`, and which
 * build of them: the one for the place the server runs in. (A package linked
 * from a workspace gives its source, see `linked-source.ts` of the Vite plugin.)
 */
function packagesOf({ edge, selfContained, conditions = runtimeConditions() }: BuildSsrBundleOptions): NonNullable<UserConfig['ssr']> {
  const resolve = { conditions: ['module', ...(edge ? ['worker', 'browser'] : conditions), 'development|production'] }
  if (edge) return { target: 'webworker', noExternal: true, resolve }
  // `@pyreon/zero/server` names Vite in build code, which a server never runs.
  if (selfContained) return { external: [...OPTIONAL_NATIVE_PEERS, 'vite'], noExternal: true, resolve }

  return { external: [...OPTIONAL_NATIVE_PEERS], resolve }
}

/**
 * Run a programmatic Vite `build()` against the synthetic entry.
 *
 * Owns the env-flag set/clear recipe in a try/finally — both the SSG
 * and SSR/ISR plugins go through this same helper, so the cleanup
 * contract can never diverge. Pre-extraction the recipe lived inline
 * in `ssg-plugin.ts` and any new mode-plugin would have copy-pasted
 * it (with the typical "I'll just tweak one thing" drift hazard).
 *
 * The `external: [/^node:/]` keeps Node builtins from being bundled.
 * They resolve natively on Node/Bun and — via the `nodejs_compat` flag —
 * on Cloudflare workerd (see `buildInnerBuildOptions` above). Same
 * `target: 'esnext'` and `format: 'es'` as the SSG sub-build so the
 * runtime contract is identical across modes.
 */
export async function buildSsrBundle(options: BuildSsrBundleOptions): Promise<void> {
  // Lazy-load Vite so the plugin doesn't pull it into the runtime dep
  // graph at module-evaluation time. Same pattern as ssg-plugin.ts.
  const vite = await import('vite')
  const { build } = vite

  // Re-assemble zero's plugin chain plus `@pyreon/vite-plugin` (JSX
  // compiler) — every Pyreon app already has both. Loading both
  // lazily keeps this helper off the module-eval critical path.
  // Env-flag gate prevents the inner plugin instance from re-triggering
  // its own closeBundle. The in-process marker (`_enterInnerBuild`)
  // rides along so plugin instances constructed during this sub-build
  // can tell a GENUINE inner build from an env flag leaked in from a
  // parent process — see build-flags.ts.
  process.env[options.envFlag] = '1'
  _enterInnerBuild()
  try {
    const [{ zeroPlugin }, pyreonModule] = await Promise.all([
      import('./vite-plugin'),
      import('@pyreon/vite-plugin'),
    ])
    const pyreon = (pyreonModule as { default: (options?: PyreonPluginOptions) => unknown }).default

    // Forward user-supplied plugins from the outer Vite config so non-
    // zero plugins (most importantly @pyreon/zero-content's content()
    // plugin which transforms .md → .tsx and serves
    // virtual:zero-content/* modules) work inside the SSG path-
    // enumeration + per-page render passes.
    //
    // Two categories of plugins are EXCLUDED from inner-build forwarding:
    //
    // 1. Re-added by the inner build via `[pyreon(), zeroPlugin()]` —
    //    adding them twice crashes with duplicate-hook / duplicate-
    //    virtual-module / duplicate-helper-declaration errors.
    //    The pyreon JSX plugin is registered with name `pyreon` (see
    //    `packages/tools/vite-plugin/src/index.ts:625`), NOT
    //    `pyreon-vite-plugin` (which is the PACKAGE name). zeroPlugin
    //    auto-mounts `ssg`/`ssr`/`images`/`fonts`/`font-import` based on
    //    user config — those also re-instantiate inside the inner build.
    //
    // 2. Stateful plugins from `@pyreon/zero` that the user imports +
    //    adds to the chain themselves. These capture `distDir` from
    //    their OUTER `configResolved` hook but their `closeBundle` runs
    //    AFTER the inner build returns control to the outer flow.
    //    Forwarding the plugin INSTANCE causes the inner build's
    //    `configResolved` to mutate the captured `distDir` to the inner
    //    sub-dist (`<dist>/.zero-ssg-server`), so the outer
    //    `closeBundle` then writes output to the WRONG location.
    //    Symptom: `sitemap.xml` disappears from `dist/` because
    //    `seoPlugin`'s distDir got rewritten. Same shape would apply
    //    to `og-image`, `favicon`, `ai`, `i18n-routing`.
    //    These plugins DON'T need to be in the inner build anyway —
    //    they're output-emission plugins, not source-transform or
    //    virtual-module-serving plugins.
    //
    // EVERY OTHER plugin (including `pyreon-zero-content` which is the
    // most important non-zero plugin in practice — it transforms `.md`
    // → `.tsx` AND serves `virtual:zero-content/*` modules, both needed
    // inside the SSG inner build for `getStaticPaths` enumeration) is
    // forwarded as-is.
    const RE_ADDED_PLUGIN_NAMES = new Set([
      // Category 1 — re-added by the inner build:
      'pyreon',
      'pyreon-zero',
      'pyreon-zero-ssg',
      'pyreon-zero-ssr',
      'pyreon-zero-images',
      'pyreon-zero-fonts',
      'pyreon-zero-font-import',
      // Category 2 — stateful output-emission plugins that mutate
      // captured state in `configResolved` (see comment above):
      'pyreon-zero-seo',
      'pyreon-zero-og-image',
      'pyreon-zero-favicon',
      'pyreon-zero-ai',
      'pyreon-zero-i18n-routing',
    ])
    const forwardable = options.outerPlugins
      ? pickUserPlugins(
          options.outerPlugins.resolved,
          await collectUserPluginObjects(options.outerPlugins.declared),
          isForeignViteEnvironment(options.outerPlugins.environment, vite),
        )
      : []
    const userPlugins = forwardable.filter((p) => {
      const name = typeof p === 'object' && p !== null ? (p as { name?: string }).name : ''
      if (!name) return true
      return !RE_ADDED_PLUGIN_NAMES.has(name)
    })

    // Synthesize the inner build's zero config with the outer build's
    // resolved base. The plugin's `config()` return BEATS the inline
    // `build({base})` arg in Vite's merge order (the PR #1395 trap), so
    // we must inject the base via `zeroPlugin(userConfig)` not via the
    // top-level build call. Defaulting back to `userConfig` when no
    // base was forwarded (e.g. older callers).
    //
    // Only a PATH base is a route base too (see `routeBaseOf`). A `./` or CDN
    // asset base goes to Vite alone (top-level `base` below); giving it to
    // zero would make the inner router's base `/.` or `/https://…`.
    const innerZeroConfig: ZeroConfig =
      options.base !== undefined && options.base !== '/' && isRoutePath(options.base)
        ? { ...options.userConfig, base: options.base }
        : options.userConfig

    const { mode = 'production', envDir, envPrefix } = options.env ?? {}

    await build({
      root: options.root,
      mode,
      ...(envDir === undefined ? {} : { envDir }),
      ...(envPrefix === undefined ? {} : { envPrefix }),
      logLevel: 'error',
      configFile: false,
      publicDir: false,
      // Also pass at top-level for any non-zero consumer that reads
      // `resolvedConfig.base` directly (forwarded plugins, etc.).
      ...(options.base !== undefined ? { base: options.base } : {}),
      // The pyreon plugin is re-CONSTRUCTED rather than forwarded (its
      // `configResolved` would rewrite captured output paths — see category 1
      // above), so the user's transform options have to be carried across by
      // hand. Not all of them may cross: `ssr.entry` would replace the
      // synthetic entry this build exists to compile. See
      // `inner-pyreon-options.ts` for the per-option split and why it is typed
      // as a total Record.
      plugins: [
        ...packagePlugins(options),
        syntheticEntryResolvePlugin(options.entryPath, options.root),
        pyreon(innerPyreonOptions(forwardable)),
        zeroPlugin(innerZeroConfig),
        ...userPlugins,
      ] as Plugin[],
      ssr: packagesOf(options),
      // NOTE the user's `resolve` block is not carried over, so a
      // `resolve.alias` from their vite.config does not reach this build. That
      // is an un-threaded surface, NOT a known failure — if an alias ever turns
      // out to be load-bearing for a prerendered route, thread it the way
      // `base` / `assetsInlineLimit` / `assetsDir` are threaded above, each
      // with the bug that motivated it.
      ...(options.css !== undefined ? { css: options.css } : {}),
      // Vite leaves `process.env.NODE_ENV` as a RUNTIME read in SSR builds,
      // and the scaffolded Dockerfiles / wrangler config never set it — so
      // the deployed server ran in development mode: dev-only diagnostics
      // on, server-action errors returning raw `err.message`. This bundle is
      // a production artifact by definition.
      define: { 'process.env.NODE_ENV': JSON.stringify('production'), ...outerTold(forwardable), ...options.define },
      build: buildInnerBuildOptions(options),
    })
  } finally {
    _exitInnerBuild()
    delete process.env[options.envFlag]
  }
}

/**
 * The path a synthetic entry is written to: `<dir>/<name>` with a per-build
 * suffix (`__pyreon-zero-ssg-entry-<pid>-<random>.js`). `dir` is Vite's
 * resolved `cacheDir`, never the app root.
 *
 * - Per build: a fixed name made two builds of the SAME root collide — the
 *   first to finish removed the file under the other (`Cannot resolve entry
 *   module`). Ordinary for a tool that ships its own app (two `atlas build`
 *   runs in one CI job, test files building in parallel).
 * - In the cache dir: the root can be read-only (an app shipped inside an
 *   installed package under Yarn PnP or a Nix store) and is the user's
 *   working tree; a cache dir is writable scratch by definition. The entry's
 *   bare imports still resolve from the root (`syntheticEntryResolvePlugin`).
 *
 * The stem is unchanged, so `__pyreon-zero-ss{g,r}-entry*.js` gitignores an
 * entry an older zero left in the root.
 */
export function syntheticEntryPath(dir: string, filename: string): string {
  const unique = `${process.pid}-${randomBytes(4).toString('hex')}`
  return join(dir, filename.replace(/\.js$/, `-${unique}.js`))
}

/**
 * Resolve the synthetic entry's bare imports (`@pyreon/zero/server`,
 * `@pyreon/head/ssr`, …) as if it sat in the app root, where it used to be
 * written. It now lives in the cache dir (see `syntheticEntryPath`), and a
 * node_modules walk from there can reach a different copy — or none.
 * Relative, absolute, virtual and `\0` ids pass through untouched.
 */
export function syntheticEntryResolvePlugin(entryPath: string, root: string): Plugin {
  const stand_in = join(root, '__pyreon-zero-entry.js')
  return {
    name: 'pyreon-zero:synthetic-entry-resolve',
    enforce: 'pre',
    resolveId(id, importer, opts) {
      if (importer !== entryPath) return null
      if (id.startsWith('.') || id.startsWith('/') || id.startsWith('\0') || id.startsWith('virtual:')) return null
      return this.resolve(id, stand_in, { ...opts, skipSelf: true })
    },
  }
}

/**
 * Write the synthetic entry to disk inside the project root. The path
 * must sit at `root` (not under `node_modules/`) so its imports resolve
 * relative to the user's source tree — the inner build's plugin chain
 * picks it up identically to user-authored code.
 *
 * Caller is responsible for cleanup (best-effort `rm` in a `finally`
 * block at the call site). The helper just writes the file.
 */
export async function materializeEntry(entryPath: string, source: string): Promise<void> {
  // The cache dir may not exist yet (a cold project, a custom `cacheDir`).
  await mkdir(dirname(entryPath), { recursive: true })
  await writeFile(entryPath, source, 'utf-8')
}

/**
 * Write `content` to `target` atomically: write to a sibling temp file
 * first, then `rename` into place. Rename is an atomic syscall on POSIX
 * (and Windows for same-volume renames) — readers either see the OLD
 * content or the FULL new content, never a half-written file.
 *
 * Used for manifests that adapters consume (`_redirects`,
 * `_pyreon-ssg-paths.json`, etc.). A SIGINT
 * during a sequential plain-`writeFile` chain in `closeBundle` would
 * leave partial state: half the manifests pointing at the new render,
 * half the old. Atomic writes mean each manifest is independently
 * consistent.
 *
 * Per-page HTML writes (`dist/<path>/index.html`) intentionally do NOT
 * use this — they're individually-readable files (no cross-file
 * invariants), and the rename-per-page cost on 10k-path sites would
 * be significant.
 *
 * The temp name is random: containers that share a folder can have the same
 * process id, and would write and rename one temp file.
 *
 * @internal
 */
export async function writeFileAtomic(target: string, content: string | Uint8Array): Promise<void> {
  const tmp = `${target}.tmp.${randomUUID()}`
  try {
    await writeFile(tmp, content)
    await rename(tmp, target)
  } catch (err) {
    // Best-effort cleanup — if rename succeeded the tmp file is gone;
    // if it failed (or writeFile failed), unlink it. unlink-on-missing
    // is fine.
    try {
      await unlink(tmp)
    } catch {
      // Already gone (rename succeeded, or writeFile never produced it).
    }
    throw err
  }
}

/**
 * Inject a rendered SSR result into the index.html template. Prefers
 * Pyreon's `<!--pyreon-head-->` / `<!--pyreon-app-->` /
 * `<!--pyreon-scripts-->` placeholders; falls back to inserting before
 * `</head>` / inside `<div id="app">` / before `</body>` so a bare
 * Vite-style `index.html` (no Pyreon comments) still receives content.
 *
 * Shared so the 404 emission path AND any future SSR-side
 * template-injection logic apply the exact same injection rules —
 * keeps rendered pages subject to the same head/body/scripts pipeline
 * (styler tag, @pyreon/head meta, hashed asset preload links).
 *
 * @internal
 */
export function injectIntoTemplate(
  template: string,
  result: {
    appHtml: string
    head: string
    loaderScript: string
    /** `useHead({ htmlAttrs })` — written into the template's `<html>` tag. */
    htmlAttrs?: Record<string, string> | undefined
    /** `useHead({ bodyAttrs })` — written into the template's `<body>` tag. */
    bodyAttrs?: Record<string, string> | undefined
  },
): string {
  // Every insertion below is a FUNCTION replacement (or string slicing),
  // never a string replacement: `String.prototype.replace` interprets
  // `$$`, `$&`, `` $` ``, `$'` and `$n` in a STRING replacement even when
  // the search is a literal, and rendered HTML / head tags / loader JSON
  // routinely contain them (prices, code samples, regexes) — `<p>$$5</p>`
  // rendered `$5`, and `$'` spliced the rest of the template into the page.
  // Same rule `@pyreon/server`'s `processTemplate` follows.
  // The page's `useHead({ htmlAttrs, bodyAttrs })` goes into the TEMPLATE's
  // own `<html>` / `<body>` tags before anything is inserted, so rendered
  // markup can never be mistaken for them (#5002: SSG kept the template's
  // `<html lang>` for every page and locale).
  let html = applyDocumentAttrs(template, result.htmlAttrs, result.bodyAttrs)
  if (html.includes('<!--pyreon-head-->')) {
    html = html.replace('<!--pyreon-head-->', () => result.head)
  } else if (result.head) {
    html = html.replace('</head>', () => `${result.head}</head>`)
  }
  if (html.includes('<!--pyreon-app-->')) {
    html = html.replace('<!--pyreon-app-->', () => result.appHtml)
  } else if (result.appHtml) {
    // Find `<div id="app">` (either quote style) with linear indexOf
    // rather than a regex, to avoid CodeQL polynomial-regex flags AND
    // any genuine backtracking risk on attacker-controlled templates.
    // Both `id="app"` and `id='app'` shapes are matched.
    const findOpenAppDiv = (s: string): number => {
      const candidates = ['<div id="app">', "<div id='app'>"]
      let best = -1
      for (const c of candidates) {
        const i = s.indexOf(c)
        if (i !== -1 && (best === -1 || i < best)) best = i
      }

      return best
    }
    const openIdx = findOpenAppDiv(html)
    if (openIdx !== -1) {
      const openLen = '<div id="app">'.length // both quote styles same length
      const closeIdx = html.indexOf('</div>', openIdx + openLen)
      if (closeIdx !== -1) {
        html =
          html.slice(0, openIdx) +
          `<div id="app">${result.appHtml}</div>` +
          html.slice(closeIdx + '</div>'.length)
      } else {
        html = html.replace('</body>', () => `<div id="app">${result.appHtml}</div></body>`)
      }
    } else {
      html = html.replace('</body>', () => `<div id="app">${result.appHtml}</div></body>`)
    }
  }
  if (html.includes('<!--pyreon-scripts-->')) {
    html = html.replace('<!--pyreon-scripts-->', () => result.loaderScript)
  } else if (result.loaderScript) {
    html = html.replace('</body>', () => `${result.loaderScript}</body>`)
  }

  return html
}

/**
 * Dedup mkdir calls across a per-path render loop. Concurrent workers
 * often mkdir the SAME directory; without dedup, every path makes its
 * own `mkdir(dirname, { recursive: true })` call — N filesystem
 * syscalls for N paths even when they share parent directories.
 *
 * `mkdirOnce` returns a cached Promise per directory string. First
 * call launches the mkdir; concurrent callers await the SAME Promise.
 * After resolution the Promise stays cached — subsequent paths skip
 * the mkdir entirely.
 *
 * Cache is per-build: cleared at the start AND end of each
 * `closeBundle` via `_resetMkdirCache()`.
 *
 * @internal
 */
const _mkdirCache = new Map<string, Promise<void>>()

export async function mkdirOnce(dir: string): Promise<void> {
  let p = _mkdirCache.get(dir)
  if (!p) {
    p = mkdir(dir, { recursive: true }).then(() => undefined)
    _mkdirCache.set(dir, p)
  }
  await p
}

export function _resetMkdirCache(): void {
  _mkdirCache.clear()
}

export function _peekMkdirCacheSize(): number {
  return _mkdirCache.size
}
