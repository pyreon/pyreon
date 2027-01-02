/**
 * @pyreon/vite-plugin — Vite integration for Pyreon framework.
 *
 * Applies Pyreon's JSX reactive transform to .tsx, .jsx, and .pyreon files,
 * and configures Vite to use Pyreon's JSX runtime.
 *
 * ## Basic usage (SPA)
 *
 *   import pyreon from "@pyreon/vite-plugin"
 *   export default { plugins: [pyreon()] }
 *
 * ## Drop-in compat mode (zero code changes)
 *
 *   import pyreon from "@pyreon/vite-plugin"
 *   export default { plugins: [pyreon({ compat: "react" })] }
 *
 * Aliases `react`, `react-dom`, `vue`, `solid-js`, or `preact` imports to
 * Pyreon's compat packages — existing code works without changing imports.
 *
 * ## SSR mode
 *
 *   import pyreon from "@pyreon/vite-plugin"
 *   export default { plugins: [pyreon({ ssr: { entry: "./src/entry-server.ts" } })] }
 *
 * In SSR mode, the plugin adds dev server middleware that:
 *   1. Loads your server entry via Vite's `ssrLoadModule`
 *   2. Calls the exported `handler` or default export (Request → Response)
 *   3. Returns the SSR'd HTML for every non-asset request
 *
 * For production, build separately:
 *   vite build                                                  # client bundle
 *   vite build --ssr src/entry-server.ts --outDir dist/server   # server bundle
 */

import {
  type Dirent,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import {
  dirname,
  isAbsolute,
  join as pathJoin,
  relative as pathRelative,
  resolve as pathResolve,
} from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  _getCompatTarget,
  _isPyreonWorkspaceFile,
  _isUnaliasedFrameworkImport,
  _unaliasedImportWarning,
  COMPAT_ALIASES,
  type CompatFramework,
} from './compat-aliases'
import { _handleSsrRequest, askedAddress, withoutBase } from './dev-ssr'
import { _isTruthyEnv } from './env'
import { appPackages, broughtAlong, installedPyreonPackages, pyreonFolders } from './app-packages'
import { clientCommonjs } from './client-commonjs'
import { isInstalled, packageDir } from './installed-packages'
import { linkedSource, linkedSourcePlugin, mayHaveModuleUrl } from './linked-source'
import { type CompatPackages, compatPackages, requireToImport } from './compat-libraries'
import { compatAttributeEdits, foldNodeEnvProduction } from './ast-rewrite'
import {
  componentModuleSignals,
  hotSignalEdits,
  readReactiveCalls,
  signalNameEdits,
  storeSignals,
} from './reactive-calls'
import { answerHydrates } from './hydrates-flag'
import { scriptControls } from './script-controls'
import { createAppScriptFilter } from './store-hmr'
import {
  detectPlain,
  jsStringLiteral,
  type CollapsibleSite,
  scanCollapsibleSites,
  transformDeferInline,
  transformJSX,
} from '@pyreon/compiler'
import { isBuildOutput } from '@pyreon/compiler/build-output'
import { JSX_AUTO_IMPORTS } from '@pyreon/compiler/jsx-auto-imports'
import {
  DEV_ERROR_PRINTER_ID,
  DEV_ERROR_PRINTER_IMPORT,
  DEV_ERROR_PRINTER_SOURCE,
  devErrorPrinterScriptTag,
} from './dev-error-printer'
import {
  configuredOutputDirs,
  outputDirOf,
  outputDirsToSkip,
  recordedOutputDirs,
  recordOutputDir,
} from './build-output-dirs'
import { mayPassInnerHtml } from './inner-html'
import { type IslandCall, islandCalls } from './island-calls'
import { createPrimitiveImports } from './jsx-imports'
import { buildLpihClientScript, registerLpihMiddleware } from './lpih-bridge'
import { ModuleSyntax } from './module-syntax'
import { exportedSignals, importedSignals } from './signal-exports'
import { isPyreonPackageFile } from './pyreon-package-file'
import { isPyreon, librariesOn, nameOf } from './libraries'
import type { OwnVersions } from './own-version'
import { bareSpecifierPackage, externalSpecifier, noExternalMatches, pyreonOptionalPeersOf, readPackageJson } from './optional-peers'
import { serverConditionFor } from './server-condition'
import { SourceMapChain, type SourceMapLike } from './source-map-chain'
import { checkUsers, checkWritten, defineUsers } from './users-flag'
import type { CollapseResolver } from './rocketstyle-collapse'
import { createFilter, defaultClientConditions } from 'vite'
import type { FilterPattern, IndexHtmlTransformContext, Plugin, ViteDevServer } from 'vite'

// Dev-mode counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// Lazy — the resolver module (and its `vite` SSR machinery) must NOT be
// on the static import path of this cheap entry. It loads ONLY when
// `pyreon({ collapse })` is enabled AND a collapsible site is scanned;
// collapse-off consumers never pull it (bundle-budget + cold-load).
let _createCollapseResolver: ((root: string) => Promise<CollapseResolver>) | null = null

async function loadCreateCollapseResolver(): Promise<(root: string) => Promise<CollapseResolver>> {
  if (!_createCollapseResolver) {
    _createCollapseResolver = (await import('./rocketstyle-collapse')).createCollapseResolver
  }

  return _createCollapseResolver
}

// Virtual module ID for the HMR runtime
const HMR_RUNTIME_ID = '\0pyreon/hmr-runtime'
const HMR_RUNTIME_IMPORT = 'virtual:pyreon/hmr-runtime'

// Virtual module ID for the auto-generated islands registry. See
// `prescanIslandDeclarations` + the `load` hook for emit shape. Consumed by
// `hydrateIslandsAuto()` in `@pyreon/server/client`.
const ISLANDS_REGISTRY_ID = '\0pyreon/islands-registry'
const ISLANDS_REGISTRY_IMPORT = 'virtual:pyreon/islands-registry'

export type { CompatFramework }

/**
 * What the `pyreon` plugin publishes on its Vite `api` field.
 *
 * Read it by finding the plugin by name in a resolved config's `plugins`
 * array. `@pyreon/zero` uses this to carry the user's transform options into
 * the nested SSR/SSG sub-build it runs over the same source.
 */
export interface PyreonPluginApi {
  /** Exactly the options the instance was constructed with. */
  pyreonOptions: PyreonPluginOptions
  /**
   * The `define` this instance has written into its browser build: whether the
   * app has users (`users`). A server build that follows it takes the same.
   * Empty when the build leaves that open: a library, the dev server, a server
   * build.
   */
  told: Record<string, string>
}

export interface PyreonPluginOptions {
  /**
   * Project-wide Plain Mode. Every app module (anything outside
   * `node_modules`) is compiled as plain JavaScript reactivity — no
   * `'use plain'` directive needed. Importing a marker (`state`, `derived`,
   * `signalOf`) already activates a single file; this option additionally
   * makes props destructuring (`function Card({ title })`) and reactive early
   * returns live in EVERY component. A module can opt out with a
   * `'use classic'` directive. Classic `signal()` code keeps working unchanged
   * in a plain project — the pre-pass only rewrites plain bindings.
   *
   * @default false
   * @example
   * ```ts
   * export default defineConfig({ plugins: [pyreon({ plain: true })] })
   * ```
   */
  plain?: boolean

  /**
   * Restrict which modules the JSX transform runs on (the Vite-plugin
   * `createFilter` convention — picomatch globs, regexes, or arrays).
   * Default: every JSX-bearing module EXCEPT `node_modules`, where only
   * `@pyreon/*` packages are transformed. A third-party package shipping
   * untranspiled `.jsx` (reachable once it is in `optimizeDeps.exclude`) must
   * not have its React JSX reinterpreted as Pyreon JSX — pass `include` to
   * opt one in deliberately.
   */
  include?: FilterPattern
  /** Modules the transform must never touch — see `include`. */
  exclude?: FilterPattern
  /**
   * Alias imports from an existing framework to Pyreon's compat layer.
   *
   * This lets you drop Pyreon into an existing project with zero code changes —
   * `import { useState } from "react"` will resolve to `@pyreon/react-compat`.
   *
   * @example
   * pyreon({ compat: "react" })   // react + react-dom → @pyreon/react-compat
   * pyreon({ compat: "vue" })     // vue → @pyreon/vue-compat
   * pyreon({ compat: "solid" })   // solid-js → @pyreon/solid-compat
   * pyreon({ compat: "svelte" })  // svelte + svelte/store → @pyreon/svelte-compat
   * pyreon({ compat: "preact" })  // preact + hooks + signals → @pyreon/preact-compat
   */
  compat?: CompatFramework

  /**
   * Whether the app has users that sign out. The browser build then keeps what
   * `resetScope()` and `<UserScope>` need.
   *
   * Unset, the build finds that out from the sources of the app and of the
   * packages it uses, and leaves this code out of an app that signs nobody out.
   * When it cannot tell, it keeps the code and names the file in the build log.
   *
   * `true`: for a sign-out that neither shows, for example in another app on
   * the same origin. `false`: nobody signs out, whatever the search cannot
   * see. The finished files are checked all the same: the build stops when
   * one of the two is in them. In an app with `@pyreon/zero`, set `users` in
   * the options of `zero()`.
   */
  users?: boolean | undefined

  /**
   * Enable SSR dev middleware.
   *
   * Pass an object with `entry` pointing to your server entry file.
   * The entry must export a `handler` function: `(req: Request) => Promise<Response>`
   * or a default export of the same type.
   *
   * @example
   * pyreonPlugin({ ssr: { entry: "./src/entry-server.ts" } })
   */
  ssr?: {
    /** Server entry file path (e.g. "./src/entry-server.ts") */
    entry: string
  }

  /**
   * Auto-discover `island()` declarations and expose them as
   * `virtual:pyreon/islands-registry` for `hydrateIslandsAuto()` in
   * `@pyreon/server/client`.
   *
   * Eliminates the manual sync between `island()` declarations and the
   * client-side `hydrateIslands({ ... })` registry — typo / forgotten entry /
   * registry drift is the #1 author foot-gun for islands.
   *
   * Defaults to `true`. The prescan is cheap (regex over the same files
   * already walked by `prescanSignalExports`); set to `false` only if you
   * have a reason not to support `hydrateIslandsAuto()`.
   *
   * `hydrate: 'never'` islands are deliberately OMITTED from the auto-
   * registry — the whole point of the strategy is shipping zero client JS,
   * so registering a loader (which would pull the component module into the
   * client bundle graph) defeats it.
   *
   * `hydrateIslandsAuto()` requires the generated registry — import the
   * virtual module as a NAMESPACE and pass it. (A `@pyreon/zero` app does NOT
   * need this at all: islands declared via `import { island } from
   * '@pyreon/zero'` self-hydrate on mount, so `startClient({ routes })` is
   * enough.)
   *
   * @example
   * pyreon({ islands: true })
   *
   * // src/entry-client.ts (bare @pyreon/vite-plugin app)
   * import { hydrateIslandsAuto } from '@pyreon/server/client'
   * import * as islands from 'virtual:pyreon/islands-registry'
   * hydrateIslandsAuto(islands)
   */
  islands?: boolean

  /**
   * **LPIH auto-bridge** — zero-config Live Program Inlay Hints in dev.
   *
   * When `true` (the default in dev), the plugin auto-wires the LPIH
   * cache file: the browser-side activates devtools + polls fire data
   * every `intervalMs` (250ms default), and the dev-server middleware
   * receives the POST + writes `<project-root>/.pyreon-lpih.json` using
   * the atomic-rename pattern from `@pyreon/reactivity/lpih`. The LSP
   * (`pyreon-lint --lsp`) auto-discovers that file, so the end-to-end
   * "save file → see fire counts" loop needs ZERO user wiring.
   *
   * Set to `false` to opt out (e.g. if you're wiring `startLpihPolling()`
   * yourself from a non-browser runtime, or you want LPIH off entirely).
   * Pass an object to override the interval or the cache-file path.
   *
   * Build-only consumer: production builds skip injection entirely.
   *
   * @example
   * pyreon({ lpih: true })                          // default in dev
   * pyreon({ lpih: false })                         // opt out
   * pyreon({ lpih: { intervalMs: 500 } })           // slower poll
   * pyreon({ lpih: { cachePath: '/tmp/x.json' } })  // custom path
   */
  lpih?: boolean | PyreonLpihOptions

  /**
   * Dev throw-time fix printer. When a component/effect throws in DEV and the
   * message matches a known Pyreon foot-gun (`@pyreon/compiler/diagnose`'s
   * catalog), print its cause + fix + fix-code to the console right at throw
   * time. Injected as a tiny dev-only `<script type="module">`; the runtime
   * never imports the compiler (the plugin owns the wiring). Zero cost in
   * production — the script is never injected for builds.
   *
   * Default `true` in dev; `false` to opt out.
   *
   * @example
   * pyreon({ devErrorPrinter: false })  // opt out
   */
  devErrorPrinter?: boolean
  /**
   * Dev-server project map for AI coding assistants: `<root>/.pyreon/context.json`,
   * written at start and refreshed on save. Default `true` in dev; `false` to
   * opt out — for a dev server whose root is not the user's project (a tool
   * that ships its own app, like `atlas dev`, whose root sits inside an
   * installed package: the map would describe the tool and land in its
   * install directory). Never runs in a build.
   */
  projectContext?: boolean

  /**
   * P0 — opt-in compile-time rocketstyle wrapper collapse. `true` uses
   * the default provider and theme (PyreonUI from @pyreon/ui-core, theme
   * from @pyreon/ui-theme). The mode is the one rocketstyle reads. Pass an object to
   * override. OFF by default (zero behaviour change). When on, the
   * plugin SSR-resolves every literal-prop call site of a candidate
   * component (real component, light + dark) and the compiler collapses
   * the 5-layer wrapper mount into a single `_rsCollapse` cloneNode.
   * Only the CLIENT graph is collapsed — the SSR graph keeps the normal
   * mount (and the resolver itself uses SSR render).
   *
   * @example pyreon({ collapse: true })
   * @example pyreon({ collapse: { components: ['Button', 'Badge'] } })
   */
  collapse?: boolean | PyreonCollapseOptions

  /**
   * Compile-to-string SSR fast path (`ssrTemplate`). Lowers an eligible
   * static-skeleton JSX subtree to a single `_ssr(["<li>…","</li>"], hole0, …)`
   * string template (the SSR analog of the DOM `_tpl()` cloneNode path — card
   * ~9× Solid, list-50 clear lead). Every hole resolves through the SAME
   * `renderNode` the h() path uses, so the produced HTML is BYTE-IDENTICAL and
   * hydration is unaffected.
   *
   * DEFAULT (`undefined`): **auto** — the plugin enables it for the SSR module
   * graph ONLY when `@pyreon/runtime-server` is resolvable from the app (the
   * `_ssr`/`_esc` helpers live there, and `_ssr` returns an `instanceof`-branded
   * `RawHtml` that the app's OWN `renderToString` must recognize). When it is NOT
   * resolvable, the plugin gracefully FALLS BACK to the h() SSR path (never a
   * build/500 crash) and warns once in dev. `true` forces it on (you accept the
   * `@pyreon/runtime-server` dep requirement); `false` forces the h() path.
   */
  ssrTemplate?: boolean

  /**
   * Absorb COMPONENT children into the enclosing `_tpl()` template instead of
   * bailing the element to `h()` (client emit only). Default **true**.
   *
   * Worth a measured 12.6% of the 2,047-component deep-tree mount. It used to
   * default off because it traded hydration retention for that: a templatized
   * element was rebuilt rather than adopted, so nothing below it hydrated.
   * Both halves of that are now closed — an absorbed element adopts its server
   * DOM (mount-hole adoption), and the shapes that cannot adopt are no longer
   * absorbed at all: the compiler only absorbs `[element*][component+]`, where
   * the hole runs to the element's own closing tag, and bails everything else
   * to `h()` exactly as this option being off would. Set it to `false` to
   * restore the pre-0.52 emit.
   */
  templatizeComponentChildren?: boolean

  /**
   * Opt-in compile-time validator emission for `@pyreon/validate`. When `true`,
   * production builds append `X._attachCompiledVerdict(…)` to every module-level
   * `const X = s.<schema>` whose IR is fully emittable, so the runtime `X.is(v)`
   * runs an inlined monomorphic validator instead of `X.parse(v).ok`. The emitted
   * verdict is byte-equivalent to the runtime (locked by the compiler's
   * emit-equivalence gate), so this only changes SPEED, never the result.
   *
   * **Currently slower, not faster.** Since the runtime `.is()` gained its own
   * verdict-only JIT, this emitted verdict (an issues-array validator in a
   * try/catch) measures ~2× SLOWER than leaving the option off (0.42–0.63×,
   * `packages/fundamentals/validate/bench/compiled-verdict.ts`, 2026-09-23).
   * It only remains useful where runtime code generation is blocked (a CSP
   * without `unsafe-eval`), which the runtime JIT cannot use.
   *
   * OFF by default (zero behaviour change). Build-only — dev keeps the runtime
   * path (which is already correct and HMR-reactive). Composed/aliased/unsupported
   * schemas are skipped silently and fall back to the runtime `.is()`.
   *
   * @example pyreon({ compileValidators: true })
   */
  compileValidators?: boolean

  /**
   * Opt-in compile-time tree-shaking for `@pyreon/validate` schemas. When
   * `true`, production builds rewrite each module-level chainable
   * `const X = s.<chain>` schema into the equivalent lean `@pyreon/validate/mini`
   * construction (`s.string().email().min(2)` → `string().check(email(),
   * minLength(2))`), importing only the constructors + actions it uses — so the
   * bundle prunes the format/range validators it doesn't. **You keep writing the
   * beautiful chainable API; the compiler produces the tree-shakeable output —
   * no second API to learn.** The rewrite is byte-equivalent (the mini actions
   * are parity-locked; the end-to-end rewrite is verdict-for-verdict identical,
   * locked by `@pyreon/validate`'s `compile-rewrite-equivalence.test.ts`).
   *
   * OFF by default (zero behaviour change). Build-only — dev keeps the chainable
   * runtime (HMR-reactive). Conservative: only statically-analyzable
   * `const X = s.<chain>` in `.ts` modules are rewritten; dynamic schemas (built
   * in a function / conditionally / with a non-literal arg) and `.tsx` schemas
   * are left as the full runtime (correct, just not pruned).
   *
   * @example pyreon({ optimizeValidators: true })
   */
  optimizeValidators?: boolean

  /**
   * **JSX auto-import for canonical primitives** — closes the Phase D2
   * gap toward "literally same .tsx file across all three targets".
   *
   * When `true` (the default), scans each `.tsx` file for bare JSX
   * references to canonical primitives (`<Stack>`, `<Inline>`, `<Text>`,
   * `<Button>`, `<Press>`, `<Field>`, `<Toggle>`) and auto-injects
   * `import { ... } from '@pyreon/primitives'` at the top of the file
   * for every primitive used but not yet imported.
   *
   * **Why this matters**: the PMTC native compiler resolves bare JSX
   * tags via its canonical-primitives table at compile time + emits
   * SwiftUI/Kotlin directly — imports would be no-ops on native targets
   * (treated as type-only). So the native source stays import-free for
   * minimal surface. The web build needs the imports for symbol
   * resolution. This auto-import lets ONE `.tsx` file work on all three
   * targets without manual import maintenance.
   *
   * Already-imported names pass through untouched (the plugin diffs the
   * existing imports against the used set before injecting). Components
   * with the same name imported from another source (e.g. a user-defined
   * `<Button>` from a local file) take precedence — the auto-import
   * only fires when the name is used + NOT already in scope.
   *
   * Defaults to `true`. Set to `false` to opt out (e.g. if your
   * project defines its own primitives or you want explicit imports
   * throughout). The scan is regex-based and runs only on `.tsx`
   * files; cost is negligible vs the JSX transform itself.
   *
   * @example pyreon({ jsxAutoImport: true })
   * @example pyreon({ jsxAutoImport: false })
   * @example pyreon({ jsxAutoImport: { mappings: [{ source: '@my/primitives', names: ['Box', 'Row'] }] } })
   */
  jsxAutoImport?: boolean | PyreonJsxAutoImportOptions
}

/**
 * Override the source / name mappings for the JSX auto-import pass.
 * Default: imports the 7 implemented canonical primitives (`Stack` /
 * `Inline` / `Text` / `Button` / `Press` / `Field` / `Toggle`) from
 * `@pyreon/primitives` AND the 2 most-used control-flow helpers
 * (`For` / `Show`) from `@pyreon/core` — so a TSX source written for
 * native (zero imports — PMTC resolves bare tags) also runs on web
 * with no manual imports.
 *
 * Pass a custom mappings array to apply the same mechanism to a
 * different primitive library, OR to extend the default set with
 * project-specific primitives.
 */
export interface PyreonJsxAutoImportOptions {
  /**
   * Source → names mappings. Each entry says "auto-import these names
   * from this source". Order matters: the first mapping that includes
   * a used name wins.
   *
   * Only the web build reads this. An app that is also built for iOS or
   * Android imports its own components explicitly.
   */
  mappings?: Array<{ source: string; names: string[] }>
}

export interface PyreonCollapseOptions {
  /**
   * Import sources whose components may collapse. Default:
   * `['@pyreon/ui-components']`. The compiler's AST scan only considers
   * a call site whose component was imported from one of these sources;
   * the conservative bail catalogue + the SSR resolver are the real
   * gate beyond that.
   */
  sources?: string[]
  /**
   * Optional local-name allowlist applied AFTER the source scan
   * (e.g. `['Button']`). Omit to collapse every collapsible component
   * from the configured sources.
   */
  components?: string[]
  /** Override the theme/mode provider. Default PyreonUI@@pyreon/ui-core. */
  provider?: { name: string; source: string }
  /** Override the theme object. Default theme@@pyreon/ui-theme. */
  theme?: { name: string; source: string }
}

export interface PyreonLpihOptions {
  /**
   * Poll interval in milliseconds. The browser-side bridge reads
   * `getFireSummaries()` and POSTs every `intervalMs` to the dev-server
   * middleware. Default 250ms — matches the LSP-debounce window so
   * editor hints settle within one frame of the typical save→hint cycle.
   *
   * Lower values (e.g. 100ms) trade dev-server CPU for snappier hints;
   * higher values (1000ms) reduce overhead for slow machines.
   */
  intervalMs?: number
  /**
   * Cache-file path override. Defaults to
   * `<projectRoot>/.pyreon-lpih.json` — the convention the LSP auto-
   * discovers (R2, #777). Override only if you need a non-default
   * location (shared mount, custom workspace layout).
   */
  cachePath?: string
}

/**
 * Walk up from `root` looking for the nearest `node_modules/@pyreon`
 * directory, then return every subdirectory name as `@pyreon/<name>`.
 *
 * This is the TRANSITIVE @pyreon/* dependency list — direct + every
 * indirect dep that any direct dep pulled in. `resolve.dedupe` needs it:
 * a user with only `@pyreon/zero` declared transitively pulls @pyreon/core,
 * @pyreon/router, @pyreon/runtime-dom, etc. — none of which appear in their
 * package.json.
 *
 * It stops at the nearest folder, unlike `installedPyreonPackages`: a name in
 * `dedupe` is resolved from the app. When another app of the workspace put
 * `@pyreon/query` 0.60 at the top, and `@pyreon/http` 0.61 of this app brought
 * its own `@pyreon/query` 0.61, the name in the list would give http the 0.60 one.
 *
 * Bun / npm / pnpm all create `node_modules/@pyreon/<name>` entries for
 * every resolved version, so a filesystem walk gives the exact set the
 * bundler will see. Returns an empty array if no `node_modules/@pyreon`
 * directory is reachable (fresh project before `bun install`, etc.) —
 * dedupe then has nothing to do, which is the correct degradation.
 */
function scanPyreonDepsTransitive(root: string): string[] {
  let dir = root
  for (let i = 0; i < 10; i++) {
    const candidate = pathJoin(dir, 'node_modules', '@pyreon')
    if (existsSync(candidate)) {
      try {
        const entries = readdirSync(candidate, { withFileTypes: true })
        return entries
          .filter((e) => e.isDirectory() || e.isSymbolicLink())
          .map((e) => `@pyreon/${e.name}`)
          .sort()
      } catch {
        return []
      }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }

  return []
}

const isTruthyEnv = _isTruthyEnv

// Return type is widened to `Plugin<any>` so the plugin remains
// assignable to consumer `UserConfig.plugins` arrays that may be typed
// against a different Vite version (e.g. vitest's bundled Vite types
// vs. our peer-declared vite ≥8). Without the explicit `any`, consumers
// on older vitest versions get a Plugin<vite8> vs Plugin<vite6/7> type
// mismatch at the seam and need an `as never` cast at the call site.
// Runtime is identical — the Plugin shape itself hasn't changed across
// vite 5/6/7/8 for the hooks we implement.

export default function pyreonPlugin(options?: PyreonPluginOptions): Plugin<any> {
  const ssrConfig = options?.ssr
  const compat = options?.compat
  // Default islands support to enabled — the prescan is cheap and the virtual
  // module is harmless if the user has no `island()` calls. Opt out only if
  // you have a specific reason.
  const islandsEnabled = options?.islands !== false

  // ── LPIH auto-bridge config ──────────────────────────────────────────────
  // Default `true` (zero-config Live Program Inlay Hints in dev). Set to
  // `false` to opt out. Object form overrides interval / cache path.
  const lpihOpt = options?.lpih
  const lpihEnabled = lpihOpt !== false
  const lpihUserCfg: PyreonLpihOptions = lpihOpt && lpihOpt !== true ? lpihOpt : {}
  // Dev throw-time fix printer (Theme 6.1b) — on by default in dev.
  const devErrorPrinterEnabled = options?.devErrorPrinter !== false
  const projectContextEnabled = options?.projectContext !== false
  const lpihIntervalMs = lpihUserCfg.intervalMs ?? 250

  // ── Compile-to-string SSR fast path (`ssrTemplate`) config ────────────────
  // Default is AUTO: the plugin enables the `_ssr` compile-to-string emit for
  // the SSR graph only when `@pyreon/runtime-server` is resolvable from the app
  // (that package owns the injected `_ssr`/`_esc` helpers, and `_ssr` returns an
  // `instanceof`-branded `RawHtml` the app's OWN `renderToString` must
  // recognize). When it is not resolvable, we fall back to the h() SSR path so a
  // default-on transform can NEVER crash an app — see anti-patterns "A compiler
  // transform that injects a bare framework-package import into USER source".
  // `true`/`false` are explicit overrides. Probed once (lazily) per plugin
  // instance and cached in `ssrTemplateAuto`.
  const ssrTemplateOpt = options?.ssrTemplate
  let ssrTemplateAuto: boolean | undefined // undefined until first SSR probe
  let ssrTemplateAutoWarned = false

  // A package linked from a workspace is read from its source.
  const linked = linkedSource()

  // ── Compiled-validator emission config (opt-in, build-only) ───────────────
  const compileValidatorsEnabled = options?.compileValidators === true

  // ── Validator tree-shake rewrite config (opt-in, build-only) ──────────────
  const optimizeValidatorsEnabled = options?.optimizeValidators === true

  // ── P0 rocketstyle-collapse config (opt-in) ───────────────────────────────
  const collapseOpt = options?.collapse
  const collapseEnabled = collapseOpt === true || (collapseOpt != null && collapseOpt !== false)
  const collapseUserCfg: PyreonCollapseOptions =
    collapseOpt && collapseOpt !== true ? collapseOpt : {}
  const collapseProvider = collapseUserCfg.provider ?? {
    name: 'PyreonUI',
    source: '@pyreon/ui-core',
  }
  if ('mode' in collapseUserCfg) {
    console.warn(
      "[Pyreon] pyreon({ collapse: { mode } }) has no effect since 0.60: a collapsed component reads the same mode as the component itself. Remove the option.",
    )
  }
  const collapseTheme = collapseUserCfg.theme ?? { name: 'theme', source: '@pyreon/ui-theme' }
  // Rocketstyle reads the mode from this context, so a collapsed component does too.
  const collapseModeContext = { name: 'context', source: '@pyreon/ui-core' }
  const collapseSources = new Set(collapseUserCfg.sources ?? ['@pyreon/ui-components'])

  // ── JSX auto-import config ───────────────────────────────────────────────
  // Default `true` — auto-injects `import { Stack, ... } from
  // '@pyreon/primitives'` (+ `For` / `Show` from `@pyreon/core`) for
  // bare JSX references. Closes the "literally same .tsx file across
  // web + native" gap — the native compiler doesn't need the imports
  // (it resolves bare tags via its own table), web does.
  const jsxAutoImportOpt = options?.jsxAutoImport
  const jsxAutoImportEnabled = jsxAutoImportOpt !== false
  const jsxAutoImportUserCfg: PyreonJsxAutoImportOptions =
    jsxAutoImportOpt && jsxAutoImportOpt !== true ? jsxAutoImportOpt : {}
  const primitiveImports = createPrimitiveImports(jsxAutoImportUserCfg.mappings ?? JSX_AUTO_IMPORTS)
  const collapseComponentFilter = collapseUserCfg.components
    ? (n: string) => collapseUserCfg.components!.includes(n)
    : null
  // Lazily created on first client-graph transform; one Vite SSR server
  // reused for every resolve in the build. Disposed in closeBundle.
  let collapseResolver: Promise<CollapseResolver | null> | null = null
  // An opted-in collapse that can collapse NOTHING says so once, not again in each watch build.
  let collapseUnavailableWarned = false

  /**
   * Lazily spin ONE programmatic Vite SSR server (bound to the project's
   * own vite config) the first time a client-graph module actually has a
   * collapsible call site. Memoized as a promise so concurrent transforms
   * share the single server. Returns null if the server fails to start
   * (graceful — every call site then keeps its normal rocketstyle mount).
   */
  function ensureCollapseResolver(): Promise<CollapseResolver | null> {
    collapseResolver ??= loadCreateCollapseResolver()
      .then((create) => create(projectRoot))
      .catch(() => null)

    return collapseResolver
  }

  let isBuild = false
  // Set from Vite's resolved config. Gates the SSR `NODE_ENV` fold below.
  let isProductionBuild = false
  // Directory → "inside a `@pyreon/*` package". Per plugin instance, so it
  // lives exactly as long as one build and is bounded by its module count.
  const pyreonDirCache = new Map<string, boolean>()
  // Directory → optional peers of the `@pyreon/*` package it belongs to.
  // Per plugin instance, bounded like `pyreonDirCache`.
  const optionalPeerCache = new Map<string, ReadonlySet<string>>()
  // Collapse is build-only by design: the resolver computes each site's
  // class from a SEPARATE nested Vite SSR server's module graph and caches
  // it. In dev that frozen class would NOT react to the user's theme-source
  // HMR edits — strictly worse than the normal mount, which IS reactive.
  // So dev keeps the normal mount; we surface that ONCE so an opted-in
  // consumer running `vite dev` isn't left wondering why nothing collapsed.
  let warnedDevCollapse = false
  let projectRoot = ''
  let installedIn: ReadonlyMap<string, string> = new Map()
  let compatServer: CompatPackages | undefined
  /** The installed packages that are built on Pyreon. */
  let libraries: ReadonlySet<string> = new Set()
  /** Loaded when a server build meets an import of an installed package. It remembers what it has looked up. */
  let versions: OwnVersions | undefined
  // Build output the prescans must not read as source — see
  // `build-output-dirs.ts`. Set in `configResolved`; empty when a harness
  // drives `buildStart` without one (then only the name-based skips apply).
  let configOutputDirs: string[] = []
  let viteCacheDir: string | undefined
  // Vite's resolved (realpath'd) root. `projectRoot` is the path the user gave,
  // which may go through a symlink (macOS `/var` → `/private/var`). Vite's
  // module ids start with the resolved one, so whatever is compared with an id
  // starts there too: the prescanned files and the path in an island's name.
  let viteRoot: string | undefined
  const sourceRoot = (): string => viteRoot ?? projectRoot
  let keepsLinks = false
  // App script modules whose top-level signals hot reload keeps (#5097): the
  // root is read on first use, after `configResolved` set it.
  const isAppScript = createAppScriptFilter(sourceRoot)
  // `include`/`exclude` — see the option docs. The default `exclude` keeps
  // third-party `node_modules` out of the transform while letting the
  // `@pyreon/*` packages (read from their `.tsx` source when linked from a
  // workspace) through.
  // A user `include` is the whole allowlist (a module listed there is opted
  // in deliberately, node_modules or not); the node_modules default applies
  // only when no `include` was given.
  const moduleFilter = createFilter(
    options?.include ?? undefined,
    options?.exclude ?? (options?.include !== undefined ? [] : [/\/node_modules\/(?!@pyreon\/)/]),
  )

  // ── Cross-module signal export registry ─────────────────────────────────
  // Tracks which modules export signal() declarations so imported signals
  // can be auto-called in JSX across file boundaries.
  // Key: normalized module ID, Value: set of exported signal names
  const signalExportRegistry = new Map<string, ReadonlySet<string>>()
  // Cache resolved import specifiers to avoid redundant resolution calls
  const resolveCache = new Map<string, string | null>()
  // Cache `isPyreonWorkspaceFile` lookups by directory — package.json reads
  // happen at most once per containing directory across the build.
  const pyreonWorkspaceDirCache = new Map<string, boolean>()
  // Framework specifiers already warned about as unaliased (one warning per
  // specifier per plugin instance; bounded by the distinct imports in the app).
  const warnedUnaliased = new Set<string>()

  // ── Island declaration registry ─────────────────────────────────────────
  // Tracks every `island(() => import('PATH'), { name: 'X', hydrate: 'Y' })`
  // call across the source tree. Keyed by absolute source-file path of the
  // declaration site so HMR can invalidate per-file. Each entry's loader path
  // is resolved relative to the file where the call was written.
  const islandRegistry = new Map<string, IslandDecl[]>()

  // PR-S12: dev-server reference captured in `configureServer`. Used by
  // the transform hook to invalidate the `virtual:pyreon/islands-registry`
  // virtual module when an island declaration changes (add / remove /
  // rename). Without this, the next dev request gets the STALE registry
  // and the new island silently fails to hydrate until a manual reload.
  let _devServer: ViteDevServer | undefined
  let disposeDevWork: (() => void) | undefined

  const api: PyreonPluginApi = { pyreonOptions: options ?? {}, told: {} }

  return {
    name: 'pyreon',
    enforce: 'pre',

    /**
     * The options this instance was constructed with, readable by another
     * plugin off `config.plugins`.
     *
     * `@pyreon/zero`'s SSG/SSR modes run a NESTED Vite build over the same user
     * source, and that inner build cannot reuse the outer plugin INSTANCE
     * (its `configResolved` would rewrite captured output paths — see
     * `ssr-build-shared.ts`). It therefore constructs a fresh `pyreon()`, which
     * for a long time was called with NO arguments — so every transform option
     * the user set silently did not apply to the SSR graph. `ssrTemplate` was
     * the sharpest case: it exists ONLY to shape the SSR emit, and the SSR pass
     * was the one place it was dropped.
     *
     * Exposed here rather than re-derived so there is a single source of truth.
     * zero decides WHICH of these may cross into a nested build (not all may —
     * `ssr.entry` would replace the synthetic entry); see
     * `inner-pyreon-options.ts` for that split.
     */
    api,

    // Server environments (and test runs) resolve `pyreon-server` before a
    // package's `browser` build: see `./server-condition`.
    configEnvironment(name, config, env) {
      const server = serverConditionFor(name, config, env)
      if (isBuild) return server
      const prebundle = linked.prebundle(() => _devServer?.environments[name])
      // Before the first request a dev server reads the app for its packages, with a JSX setting of its own: without one it
      // takes that of `tsconfig.json`, or React's, and stops where React is not installed. The layer has its own name here,
      // as in a `tsconfig.json`: the redirect of `@pyreon/core` is for the files that are served.
      const transform = { jsx: { runtime: 'automatic' as const, importSource: compat ? `@pyreon/${compat}-compat` : '@pyreon/core' } }
      if (name !== 'ssr' || !compatServer) return { ...server, optimizeDeps: { rolldownOptions: { transform, plugins: [prebundle] } } }
      // Here the export conditions are known, the app's own ones too.
      const conditions = [...(config.resolve?.conditions ?? []), ...(server?.resolve?.conditions ?? [])]

      return {
        ...server,
        optimizeDeps: {
          include: compatServer.commonjs(conditions),
          exclude: Object.keys(COMPAT_ALIASES[compat!]),
          rolldownOptions: { transform, plugins: [prebundle, requireToImport(compat!)] },
        },
      }
    },

    configResolved(resolved) {
      isProductionBuild = resolved.command === 'build' && resolved.isProduction
      configOutputDirs = configuredOutputDirs(resolved)
      viteRoot = resolved.root
      keepsLinks = resolved.resolve.preserveSymlinks
      viteCacheDir = resolved.cacheDir
      api.told = defineUsers(resolved)
    },

    renderChunk: answerHydrates,

    generateBundle: checkUsers,

    // Record where this build wrote, so a LATER build of the same project
    // (a separate `vite build --ssr --outDir dist-ssr`, or zero's nested SSR
    // pass) knows that directory is output and never prescans it as source.
    writeBundle(outputOptions, bundle) {
      const dir = outputDirOf(outputOptions)
      if (viteCacheDir && dir) recordOutputDir(viteCacheDir, dir)
      checkWritten(this, bundle)
      versions?.checkBundle(this, bundle)
    },

    config(userConfig, env) {
      isBuild = env.command === 'build'
      // Capture the project root for package resolution in resolveId. Absolute (`vite build web`
      // gives 'web'): the packages of a monorepo are above the folder the command runs in.
      projectRoot = pathResolve(userConfig.root || '.')

      // Tell Vite's dep scanner not to pre-bundle the aliased framework imports —
      // they resolve to workspace packages via our resolveId hook, not node_modules.
      const compatExclude = compat ? Object.keys(COMPAT_ALIASES[compat]) : []
      // The server must not hand the framework, or a library that imports it, to Node: see `compat-libraries.ts`.
      const packages = appPackages(projectRoot)
      compatServer = compat ? compatPackages(compat, projectRoot, packages) : undefined
      libraries = new Set(librariesOn(isPyreon, packages).map(nameOf))
      // Every `@pyreon/*` package that is installed for the app goes to
      // optimizeDeps.exclude, listed in its package.json or not. Vite's deps
      // optimizer pre-bundles node_modules deps, but a linked `@pyreon/*`
      // package is read from its source `.ts(x)` files (`linked-source.ts`),
      // which the pre-bundler can't process (`File does not exist at
      // .../node_modules/.vite/deps/@pyreon_styler.js` at runtime). And a
      // pre-bundled package brings the core and the signals it imports with it,
      // while the other packages of the app load theirs from their own files.
      // Excluded, all of them are resolved on demand via the plugin's resolveId
      // hook + Vite's normal source pipeline.
      installedIn = pyreonFolders(packages)
      const pyreonExclude = installedPyreonPackages(projectRoot, packages)
      const optimizeDepsExclude = Array.from(new Set([...compatExclude, ...pyreonExclude]))

      // Transitive @pyreon/* dedupe — default-on. Eliminates the dual-load
      // bug class at the bundler layer by forcing every @pyreon/* import to
      // resolve to ONE copy regardless of how the import chain looks (direct
      // vs transitive, hoisted vs nested). The singleton sentinel
      // (@pyreon/reactivity:registerSingleton, default-on per PR A) is the
      // detection layer for any case this misses. Together they form the
      // defense-in-depth — bundler PREVENTS, sentinel DETECTS.
      //
      // The app's package.json is not enough: a user with only @pyreon/zero
      // declared transitively pulls @pyreon/core, @pyreon/router,
      // @pyreon/runtime-dom. scanPyreonDepsTransitive() walks node_modules to
      // capture the full set.
      //
      // Escape hatch: PYREON_DISABLE_DEDUPE turns the injection off — rare
      // (browser extensions / micro-frontends that legitimately dual-load).
      // Accept any truthy string: `1`, `true`, `yes`, `on` (case-insensitive).
      // Users reach for env-var escape hatches under stress; rejecting `true`
      // because it isn't literal `'1'` is exactly the wrong moment to be
      // strict.
      const procEnv =
        typeof process !== 'undefined' && process.env
          ? (process.env as unknown as Record<string, string | undefined>)
          : undefined
      const dedupeDisabled = isTruthyEnv(procEnv?.PYREON_DISABLE_DEDUPE)
      const dedupeList = dedupeDisabled ? [] : scanPyreonDepsTransitive(projectRoot)

      // Always set OXC's JSX importSource to `@pyreon/core`. In compat mode,
      // we redirect `@pyreon/core/jsx-runtime` imports to the compat package
      // VIA `resolveId` — but ONLY for user code, never for `@pyreon/*`
      // workspace-package files (zero, router, runtime-dom, etc.). Setting
      // OXC's importSource directly to the compat package would force the
      // compat runtime on framework internals too, which they cannot handle.
      const jsxSource = '@pyreon/core'

      return {
        // `dedupe` forces every @pyreon/* import to resolve to ONE copy
        // across the module graph.
        //
        // Vite's own client conditions (`module`, `browser`,
        // `development|production`) are spelled out: a config that sets
        // `resolve.conditions` REPLACES them, so `['bun']` alone made every
        // client bundle resolve a package's server build (its `import`
        // target) instead of its `browser` one, e.g. `@pyreon/query`'s server
        // request scoping (#5019). This is the client environment only; SSR
        // keeps Vite's server conditions, which never include `browser`.
        // `bun` is no condition here: see `./linked-source`.
        resolve: {
          conditions: [...defaultClientConditions],
          ...(dedupeList.length > 0 ? { dedupe: dedupeList } : {}),
        },
        // Force every `@pyreon/*` package through Vite's transform pipeline
        // for SSR. Without this, Vite externalizes some `@pyreon/*` packages
        // (loads via Node's `import()`) while transforming others — producing
        // TWO module instances of `@pyreon/core` (one at `lib/index.js`, one
        // at `src/index.ts` of a linked package). The two instances have
        // SEPARATE `_current` lifecycle state, so `runWithHooks` sets
        // `_current` on instance A while `provide()` reads `_current` from
        // instance B → null → `provide() outside setup` warning storm.
        //
        // Real-app symptom (bokisch.com dev-404 SSR, 0.24.4): 17 spurious
        // `[Pyreon] onUnmount() called outside component setup` warnings
        // per unmatched URL hit, even though every `provide()` IS structurally
        // inside a `runWithHooks` setup window. Fix is purely a Vite
        // module-graph reconciliation; no runtime behavior change.
        //
        // The regex `/@pyreon\//` matches every framework package + every
        // user-side `@pyreon/*` import. Internal `@pyreon/*` resolution
        // chains (zero → runtime-server → core; user `_layout.tsx` →
        // ui-core → core) all converge on the same module instance.
        //
        // A library that is built on Pyreon goes with them, or Node gives it a copy of its own: see `./libraries`.
        //
        // The drag library of `@pyreon/dnd` goes with it. Its entries are folders with a package.json of their own, which
        // Node's loader refuses (ERR_UNSUPPORTED_DIR_IMPORT). npm puts the library at the app's root, where Vite would
        // keep it outside the bundle, and the built server would not start.
        ssr: {
          noExternal: [
            /@pyreon\//,
            /^@atlaskit\/pragmatic-drag-and-drop/,
            ...libraries,
            ...(compatServer?.noExternal ?? []),
          ],
        },
        worker: { plugins: () => [linkedSourcePlugin(linked)] },
        optimizeDeps: {
          exclude: optimizeDepsExclude,
          include: clientCommonjs(projectRoot, packages),
        },
        // The JSX setting of everything that is served or built.
        oxc: {
          jsx: {
            runtime: 'automatic',
            importSource: jsxSource,
          },
        },
        // The server entry answers the pages, so Vite's own fallback to index.html stays out of its way.
        // An app that sets a type keeps it, and `vite preview` serves the files of a build as before.
        ...(ssrConfig && !isBuild && !env.isPreview && userConfig.appType === undefined ? { appType: 'custom' as const } : {}),
        // In SSR build mode, configure the entry
        ...(env.isSsrBuild && ssrConfig
          ? {
              build: {
                ssr: true,
                rollupOptions: {
                  input: ssrConfig.entry,
                },
              },
            }
          : {}),
      }
    },

    // ── Pre-scan all source files for signal exports ──────────────────────
    async buildStart() {
      // Vite looks for a kept pre-bundle after this hook.
      if (_devServer) await Promise.all(Object.values(_devServer.environments).map(linked.checkPrebundle))
      // Pre-scan all source files for signal exports so the registry
      // is complete before any transforms run. This solves the build
      // ordering problem where component.tsx is transformed before
      // store.ts — without pre-scanning, the registry would be empty.
      const skipDirs = outputDirsToSkip(sourceRoot(), [
        ...configOutputDirs,
        ...(viteCacheDir ? recordedOutputDirs(viteCacheDir) : []),
      ])
      const files = collectSourceFiles(sourceRoot(), skipDirs, keepsLinks)
      prescanSignalExports(files, signalExportRegistry)

      // Mirror prescan for `island()` declarations. The result populates
      // `virtual:pyreon/islands-registry`, consumed by `hydrateIslandsAuto()`
      // in `@pyreon/server/client`. Eliminates the manual sync between
      // `island()` source-of-truth and the client `hydrateIslands({ ... })`
      // call — the #1 author foot-gun for islands.
      if (islandsEnabled) {
        prescanIslandDeclarations(files, sourceRoot(), islandRegistry)
      }
    },

    // @internal — debug accessor for tests; returns live references to
    // the per-instance caches so `cache-eviction-on-delete.test.ts` can
    // assert on contents. Symbol.for-keyed so it's not part of the
    // plugin's documented surface but stays stable across reloads.
    [Symbol.for('pyreon/vite-plugin:caches')]: {
      signalExportRegistry,
      resolveCache,
      pyreonWorkspaceDirCache,
      islandRegistry,
    },

    // ── Cache invalidation on file delete (long-running `vite dev`) ─────
    // Vite's `watchChange` hook fires on filesystem events for files in
    // the watched module graph. Without this, the four per-instance
    // caches (`signalExportRegistry`, `resolveCache`, `islandRegistry`,
    // `pyreonWorkspaceDirCache`) accumulated stale entries for the
    // entire lifetime of the dev server — a long `vite dev` session
    // that edited / renamed / deleted source files would grow each
    // cache by one entry per dead file. Bounded by total source tree
    // size in practice, but a real leak over hours of editing.
    //
    // `'create' | 'update'` events are handled implicitly by the
    // existing transform-time `recordSignalExports` /
    // `recordIslands` calls — they re-populate the registry
    // every time a file's `transform` hook fires, overwriting any
    // stale entry. So for these caches watchChange only needs to handle
    // `'delete'`. What a linked package gives depends on every file.
    watchChange(id: string, change: { event: 'create' | 'update' | 'delete' }) {
      linked.forget()
      if (change.event !== 'delete') return

      // Leak-class C diagnostic — emit per handled delete event. Bounded
      // by file-deletion count in a dev session; should grow strictly
      // monotonically with developer edit activity. Zero in a session
      // with known deletes = the watchChange hook regressed (and the
      // 4 per-instance caches will leak again).
      if (process.env.NODE_ENV !== 'production')
        _countSink.__pyreon_count__?.('vite-plugin.watchChange.delete')

      const normalized = normalizeModuleId(id)

      // 1) signalExportRegistry — keyed by normalized module id.
      signalExportRegistry.delete(normalized)

      // 2) islandRegistry — keyed by absolute source path of the
      //    declaration site (the original `id`, not normalized).
      islandRegistry.delete(id)
      // Also try the normalized form just in case the registry was
      // populated with a slightly different shape.
      if (normalized !== id) islandRegistry.delete(normalized)

      // 3) resolveCache — keyed by `${importer}::${source}` where
      //    `importer` is normalized AND values can be the deleted
      //    file's resolved path. Sweep both directions:
      //    a) entries WHERE the deleted file is the importer (this
      //       file's resolved imports are no longer relevant).
      //    b) entries WHERE the deleted file is the resolved value
      //       (other files importing the deleted file need to
      //       re-resolve so they see `null` next time).
      const importerPrefix = `${normalized}::`
      for (const [key, value] of resolveCache) {
        if (key.startsWith(importerPrefix) || value === normalized) {
          resolveCache.delete(key)
        }
      }

      // 4) pyreonWorkspaceDirCache — keyed by DIRECTORY, not file. A
      //    single file deletion doesn't invalidate the directory's
      //    workspace status (other files may still live there), so
      //    this cache stays. Bounded by source-tree directory count
      //    in any case (small + finite).
    },

    // Vite calls closeBundle on dev-server shutdown as well as build close.
    // Release deferred dev work and the lazily-created collapse resolver.
    async closeBundle() {
      disposeDevWork?.()
      // Taken out first: a watch build can start before this one is closed.
      const resolver = collapseResolver
      collapseResolver = null
      await (await resolver)?.dispose()
    },

    // ── Virtual module + compat alias resolution ─────────────────────────────
    async resolveId(id, importer, how) {
      if (id === HMR_RUNTIME_IMPORT) return HMR_RUNTIME_ID
      if (id === ISLANDS_REGISTRY_IMPORT) return ISLANDS_REGISTRY_ID
      if (id === DEV_ERROR_PRINTER_IMPORT) return DEV_ERROR_PRINTER_ID

      // A `@pyreon/*` package's optional peer is never bundled into a node SSR
      // build just because it resolves from inside the linked package (see
      // `./optional-peers`). Decided per environment: an edge environment
      // (`noExternal: true`, webworker) or an app whose `noExternal` names the
      // peer keeps Vite's outcome, as does every case Vite already makes
      // external or stubs.
      const env = this.environment
      if (isBuild && importer && env?.config.consumer === 'server' && env.config.ssr?.target !== 'webworker') {
        const pkg = bareSpecifierPackage(id)
        if (
          pkg &&
          pyreonOptionalPeersOf(importer, optionalPeerCache).has(pkg) &&
          !noExternalMatches(env.config.resolve.noExternal, pkg)
        ) {
          const resolved = await this.resolve(id, importer, { skipSelf: true })
          if (resolved && !resolved.external && isAbsolute(resolved.id)) {
            return { id: externalSpecifier(id, pkg, resolved.id.split('?')[0] ?? resolved.id), external: true }
          }

          return resolved ?? undefined
        }
        if (pkg && isInstalled(importer)) {
          const { ownVersions } = await import('./own-version')
          // Asked after the wait: several imports can come here at once, and all of them need the same one.
          versions ??= ownVersions({ isLibrary: (name) => libraries.has(name), isPyreon, packageDir, readPackageJson, noExternalMatches })
          const file = await versions.fileOf(env, pkg, id, importer)
          if (file) return this.resolve(file, importer, { skipSelf: true })
        }
      }

      // The dev-error-printer virtual module imports `@pyreon/compiler/diagnose`,
      // but the APP may not depend on `@pyreon/compiler` (most don't — it's a
      // build-tool dep, not a runtime one). Resolve it from the PLUGIN's own
      // location, which DOES depend on the compiler, so the printer works in
      // every dev app. `diagnoseError` is a pure function → instance identity is
      // irrelevant (unlike `@pyreon/core`, which stays a bare import so the
      // app's dedupe keeps it the same instance the runtime uses). Without this,
      // Vite 500s the virtual module with "Failed to resolve import
      // @pyreon/compiler/diagnose" in any app that doesn't declare the compiler.
      if (importer === DEV_ERROR_PRINTER_ID && id === '@pyreon/compiler/diagnose') {
        const self = fileURLToPath(import.meta.url)
        const resolved = (await linked.resolve(this, id, self)) ?? (await this.resolve(id, self, { skipSelf: true }))

        return resolved?.id
      }

      // `@pyreon/core/jsx-runtime` resolves to the compat package only for
      // user code — never for `@pyreon/*` framework files (zero, router,
      // runtime-dom, etc.). Without this importer guard, every JSX file in
      // the build (including the source of linked framework packages)
      // would get redirected to a compat runtime that
      // doesn't match the framework's JSX shape. Caught by `cpa-smoke-app-*-compat`.
      if (
        compat &&
        (id === '@pyreon/core/jsx-runtime' || id === '@pyreon/core/jsx-dev-runtime') &&
        importer &&
        _isPyreonWorkspaceFile(importer, pyreonWorkspaceDirCache)
      ) {
        return linked.resolve(this, id, importer, how) // the real `@pyreon/core/jsx-runtime`
      }

      const target = _getCompatTarget(compat, id)
      if (!target) {
        if (compat && _isUnaliasedFrameworkImport(compat, id) && !warnedUnaliased.has(id)) {
          warnedUnaliased.add(id)
          this.warn(_unaliasedImportWarning(compat, id))
        }

        const own = await linked.resolve(this, id, importer, how)
        if (own || !importer) return own
        const dir = broughtAlong(env, id, importer, installedIn)

        return dir ? this.resolve(id, pathJoin(dir, 'package.json'), { ...how, skipSelf: true }) : own
      }

      const resolved = (await linked.resolve(this, target, importer, how)) ?? (await this.resolve(target, importer, { skipSelf: true }))

      return resolved?.id
    },

    load(id) {
      versions?.checkFile(this, id)
      if (id === HMR_RUNTIME_ID) {
        return HMR_RUNTIME_SOURCE
      }
      if (id === ISLANDS_REGISTRY_ID) {
        // Only an app that starts its islands from the registry loads it. In
        // any other one an island brings its own loader, whatever that does.
        for (const [file, decls] of islandRegistry) {
          for (const { name, hydrate, loaderAbsPath } of decls) {
            if (loaderAbsPath || hydrate === 'never') continue
            this.warn(
              `[Pyreon] The islands registry has no loader for the island "${name}" (${pathRelative(sourceRoot(), file)}), ` +
                'so hydrateIslandsAuto() does not start it. Write its loader as `() => import(\'…\')` and nothing ' +
                'else, and export the component as the default of that module.',
            )
          }
        }

        return renderIslandsRegistry(islandRegistry, islandsEnabled)
      }
      if (id === DEV_ERROR_PRINTER_ID) {
        return DEV_ERROR_PRINTER_SOURCE
      }
    },

    async transform(code, id, transformOptions) {
      if (!moduleFilter(id)) return
      // The text Vite handed us: the source map this hook returns maps to it.
      const hookInput = code

      // ── Fold Pyreon's own `process.env.NODE_ENV` in production SSR builds ──
      // Vite replaces `process.env.NODE_ENV` in CLIENT builds but deliberately
      // leaves it as a runtime read in the SSR bundle, and `ssr.noExternal`
      // (below) bundles every `@pyreon/*` package into that server output.
      // Under Node, `process.env` is a native interceptor: each read is a
      // getenv round trip (~145ns, measured), and the framework's dev gates
      // sit on hot paths — 6 reads per signal create+read+write, 8 per
      // signal-set + computed-read. Measured on Node 26, same engine, real
      // `process.env` vs a plain object: signal create+read+write 950 → 158ns,
      // a 1,000-row SSR render whose rows hold a signal + computed 1.44 →
      // 0.74ms. Folding the literal also lets the bundler drop every dev-only
      // branch from the server bundle.
      //
      // Scoped to files INSIDE `@pyreon/*` packages: user server code keeps
      // its runtime `process.env.NODE_ENV` semantics untouched. The
      // replacement is exactly 20 characters, like the text it replaces, so
      // every line and column is unchanged and no source map is needed.
      if (
        isProductionBuild &&
        transformOptions?.ssr === true &&
        code.includes('NODE_ENV') &&
        isPyreonPackageFile(id, pyreonDirCache)
      ) {
        // AST-positioned, never raw text: the same characters inside a string
        // (zero's own `"process.env.NODE_ENV"` define key), comment, regex or
        // template text are not reads and must survive. A module that does not
        // parse keeps its runtime read.
        const foldedCode = foldNodeEnvProduction(code, id)
        if (foldedCode !== null) {
          code = foldedCode
          // A built `lib/*.js` module has nothing else for this plugin to do.
          if (/\.[cm]?js$/.test(id.split('?')[0]!)) return { code, map: null }
        }
      }

      // Every pass from here on records how it moved text, so the hook
      // returns ONE map from Vite's input to its output (see
      // `source-map-chain.ts`). The NODE_ENV fold above is same-length and
      // needs no step.
      const chain = new SourceMapChain(code, id, hookInput)
      let syntax = new ModuleSyntax(code, id)
      const ext = getExt(id)
      const isScript = ext === '.ts' || ext === '.mts' || ext === '.js' || ext === '.mjs'
      const isJsx = ext === '.tsx' || ext === '.jsx' || ext === '.pyreon'

      // ── island() calls: their names and the browser's registry ─────────
      // In every script and in every mode, so before the exits below: the
      // prescan has put the islands of a plain `src/islands.ts` into the
      // registry, and the call needs the same name when it runs. A registry
      // that changed is loaded again with the next request. (It is known by
      // the id that `resolveId` returns, not by the one an app imports.)
      if (islandsEnabled && (isScript || isJsx)) {
        const calls = islandCalls(syntax, sourceRoot())
        chain.edit(calls.flatMap((c) => c.nameEdit ?? []))
        code = chain.code
        syntax = syntax.withCode(code)
        if (recordIslands(calls, id, islandRegistry) && _devServer) {
          const mod = _devServer.moduleGraph.getModuleById(ISLANDS_REGISTRY_ID)
          if (mod) _devServer.moduleGraph.invalidateModule(mod)
        }
      }
      // ── The files of linked packages in `new URL('…', import.meta.url)` ──
      if ((isScript || isJsx) && mayHaveModuleUrl(code)) {
        chain.edit(await linked.urls(this.environment, syntax))
        code = chain.code
        syntax = syntax.withCode(code)
      }
      // What an exit without further passes hands back.
      const output = (): { code: string; map: SourceMapLike | null } | undefined =>
        chain.code === hookInput ? undefined : { code: chain.code, map: chain.map() }

      // ── Validator tree-shake rewrite (opt-in, build-only) ──────────────
      // Rewrite chainable `const X = s.<chain>` schemas to the lean
      // `@pyreon/validate/mini` form so the bundle prunes unused checks — the
      // user keeps writing the chainable API. Scoped to `.ts` modules (where
      // validation schemas overwhelmingly live), mirroring the compiled-verdict
      // `.ts` early-return: esbuild compiles the rewritten source after us.
      if (
        optimizeValidatorsEnabled &&
        isBuild &&
        ext === '.ts' &&
        code.includes('@pyreon/validate')
      ) {
        // Lazy: `optimize-validators` imports `@pyreon/compiler/validate`
        // (the TypeScript compiler API). Loaded only when the option is on, so
        // the plugin's static graph never pulls `typescript`.
        const { optimizeValidatorEdits } = await import('./optimize-validators')
        const edits = optimizeValidatorEdits(code, id)
        if (edits !== null) {
          chain.edit(edits)

          return output()
        }
      }

      // ── Compiled validator verdicts (opt-in, build-only) ───────────────
      // Runs for BOTH `.ts` (no JSX — esbuild compiles after us) and `.tsx`
      // (we stash the tail and append it AFTER the JSX compile below, so the
      // `X._attachCompiledVerdict(…)` references survive). Append-at-module-end
      // keeps every original line position intact → the source map stays exact.
      let verdictTail = ''
      if (compileValidatorsEnabled && isBuild) {
        if ((ext === '.ts' || ext === '.tsx') && code.includes('@pyreon/validate')) {
          // Lazy for the same reason as `optimizeValidators` above.
          const { buildCompiledVerdicts } = await import('./compiled-verdicts')
          const v = buildCompiledVerdicts(code, id)
          if (v) {
            // `.ts` isn't JSX-compiled by this plugin — inject + hand back to
            // esbuild. `.tsx` falls through to the JSX compile, then appends.
            if (ext === '.ts') {
              chain.append(v)

              return output()
            }
            verdictTail = v
          }
        }
      }

      // Plain Mode: a `.ts` module carrying the `'use plain'` directive or a
      // `@pyreon/core/plain` import (the store-module shape — no JSX, so it
      // would never match the JSX extensions) must still run through
      // `transformJSX`, whose plain pre-pass rewrites the markers. Without
      // this, `state()` reaches the runtime and throws its did-not-compile
      // error. Gated on a cheap string check so ordinary `.ts` files pay one
      // `includes` call and nothing else.
      // Every non-JSX script extension the pre-pass's own `getLang` handles —
      // a `.js`/`.mjs`/`.cjs`/`.cts` plain store used to be skipped here while
      // its `.jsx` sibling was transformed, and the prescan walks `.js`.
      const isPlainTs =
        (ext === '.ts' ||
          ext === '.mts' ||
          ext === '.cts' ||
          ext === '.js' ||
          ext === '.mjs' ||
          ext === '.cjs') &&
        detectPlain(code)
      // ── Scan for exported signal declarations (populate registry) ──────
      // BEFORE the extension gate: a plain `.ts` store module never reaches
      // the JSX compile, and the boot-time prescan is a walk that can miss a
      // file (created later, outside the walked root) — so a `.ts` module's
      // exported signals are registered every time it is transformed, the
      // same way a `.tsx` one's are. Parsed only when the text may export one.
      if (isScript) recordSignalExports(syntax, signalExportRegistry)
      if (!isJsx && !isPlainTs) {
        // ── The controls a script makes: `styled('select')` in a `styles.ts` ──
        // The JSX compile below writes the same lines into a `.tsx` module. Not for
        // the files of a `@pyreon/*` package: a built one is a single module, and
        // everybody who uses a part of it would carry the handling.
        if (isScript && !compat && transformOptions?.ssr !== true && !isPyreonPackageFile(id, pyreonDirCache)) {
          chain.append(scriptControls(syntax))
        }
        // ── Dev: keep a script module's top-level signals across hot reload ──
        // A store in `src/stores/app.ts` is the state a developer most
        // expects an edit to keep, and it never reaches the JSX compile
        // below, where `.tsx` modules get the same rewrite (#5097). Only app
        // modules that import `signal` from a Pyreon package and declare one
        // at the top level (read from the AST, see `reactive-calls.ts`): two
        // `includes` calls are the whole cost for every other file. The
        // footer self-accepts, so the module's `dispose` runs and saves the
        // values, then invalidates, so every importer re-executes against the
        // new module and no importer keeps the old signal.
        if (
          isScript &&
          !isBuild &&
          !compat &&
          code.includes('signal') &&
          code.includes('@pyreon/') &&
          isAppScript(id)
        ) {
          const signals = storeSignals(readReactiveCalls(syntax))
          if (signals.length > 0) {
            chain.edit(hotSignalEdits(signals, id))
            chain.append(hmrFooter(id, true))
          }
        }

        return output()
      }

      // In compat mode, skip Pyreon's reactive JSX transform but apply
      // attribute renames (className → class, htmlFor → for) so source code
      // that uses React-style attribute names works correctly.
      if (
        compat === 'react' ||
        compat === 'preact' ||
        compat === 'vue' ||
        compat === 'solid' ||
        compat === 'svelte'
      ) {
        if (compat === 'react' || compat === 'preact') {
          chain.edit(compatAttributeEdits(code, id))
        }

        return output()
      }

      // ── Scan for exported signal declarations (populate registry) ──────
      // This runs on every .tsx/.jsx file so the registry is built
      // incrementally. buildStart pre-scans all files, but this handles
      // files created/modified after buildStart (dev mode HMR).
      recordSignalExports(syntax, signalExportRegistry)

      // ── JSX auto-import for canonical primitives ───────────────────────
      // Phase D2 — auto-inject `import { Stack, ... } from
      // '@pyreon/primitives'` (+ `For` / `Show` from `@pyreon/core`)
      // for bare JSX references. Lets ONE `.tsx` file work on web
      // (needs imports for symbol resolution) AND native (PMTC
      // compiler resolves bare tags via its own table — imports are
      // no-ops there). Conservative: skips if the name is already
      // imported OR shadowed by a local declaration.
      if (jsxAutoImportEnabled) chain.edit(primitiveImports(syntax))
      const codeAfterAutoImport = chain.code

      // ── Inline-Defer pre-pass ──────────────────────────────────────────
      // Rewrites `<Defer when={x}><Modal /></Defer>` into the explicit
      // chunk-prop form so Rolldown emits a proper per-Defer chunk and
      // the main bundle drops the static `import { Modal } from ...`
      // when it's exclusively used inside this Defer's subtree. Runs
      // BEFORE the JSX→runtime transform so the downstream pipeline
      // sees an already-explicit `<Defer chunk={...}>` shape with no
      // special-casing needed in `transformJSX`. See
      // `@pyreon/compiler/defer-inline` for the rewrite contract.
      const deferResult = transformDeferInline(codeAfterAutoImport, id)
      if (deferResult.changed) chain.step(deferResult.code, deferResult.map)
      const sourceForJsx = chain.code
      for (const w of deferResult.warnings) {
        this.warn(`${w.message} (${id}:${w.line}:${w.column})`)
      }

      // ── Resolve imported signals from the registry ─────────────────────
      // Check each import in this file: if the imported module has signal
      // exports in the registry, pass them as knownSignals to the compiler.
      // The passes above add imports and move some, but bind no signal.
      const knownSignals = await importedSignals(syntax, signalExportRegistry, (source) =>
        resolveModuleId(source, id, this, resolveCache),
      )

      // Vite passes `ssr: true` when transforming for the SSR module graph
      // (both build --ssr and dev `ssrLoadModule`). The compiler emits plain
      // `h()` calls in that mode so `runtime-server` can render to a string.
      const isSsr = transformOptions?.ssr === true

      // ── P0 rocketstyle-collapse (opt-in, CLIENT graph only) ────────────
      // Never collapse the SSR graph: renderToString needs the real
      // VNode tree, AND the resolver itself SSR-renders the component —
      // collapsing the SSR graph would be circular. Resolve every
      // scanned literal-prop site once (real component, light + dark)
      // and hand the compiler a key→emission map; the compiler's AST
      // bail catalogue is the real gate, an unresolved key just falls
      // back to the normal mount.
      let collapseRocketstyle:
        | NonNullable<Parameters<typeof transformJSX>[2]>['collapseRocketstyle']
        | undefined
      if (collapseEnabled && !isBuild && !isSsr && !warnedDevCollapse) {
        warnedDevCollapse = true
        this.info(
          '[Pyreon] collapse is build-only — `vite dev` keeps the normal rocketstyle mount so theme-source edits stay HMR-reactive. Production `vite build` collapses the literal-prop sites.',
        )
      }
      if (collapseEnabled && isBuild && !isSsr) {
        const scanned: CollapsibleSite[] = scanCollapsibleSites(
          sourceForJsx,
          id,
          collapseSources,
        ).filter((s) => !collapseComponentFilter || collapseComponentFilter(s.componentName))
        if (scanned.length > 0) {
          const resolver = await ensureCollapseResolver()
          if (resolver) {
            const sites = new Map<
              string,
              {
                templateHtml: string
                lightClass: string
                darkClass: string
                rules: string[]
                ruleKey: string
              }
            >()
            const candidates = new Set<string>()
            for (const s of scanned) {
              const resolved = await resolver.resolve({
                component: { name: s.importedName, source: s.source },
                props: s.props,
                childrenText: s.childrenText,
                ...(s.childTree ? { childTree: s.childTree } : {}),
                config: {
                  provider: collapseProvider,
                  theme: collapseTheme,
                },
              })
              if (!resolved) continue
              candidates.add(s.componentName)
              sites.set(s.key, {
                templateHtml: resolved.templateHtml,
                lightClass: resolved.lightClass,
                darkClass: resolved.darkClass,
                rules: resolved.rules,
                ruleKey: resolved.key,
              })
            }
            if (sites.size > 0) {
              collapseRocketstyle = { candidates, sites, modeContext: collapseModeContext }
            }
          }
          // After the loop: a capability failure surfaces during `resolve`.
          const why = resolver
            ? resolver.unavailable()
            : '[Pyreon] collapse is OFF for this build: its resolver failed to load.'
          if (why && !collapseUnavailableWarned) {
            collapseUnavailableWarned = true
            this.warn(why)
          }
        }
      }

      // ── Resolve the effective ssrTemplate flag (compile-to-string SSR) ──────
      // Only relevant under SSR. Explicit `true`/`false` override; the default
      // (undefined) is AUTO — enabled only when `@pyreon/runtime-server`
      // resolves from the app (probed once via Vite's OWN resolver, the same one
      // SSR eval uses, so the answer matches whether the injected `_ssr` import
      // would actually resolve at render time — same instance, no 500). This is
      // the safety net: a default-on transform must never crash an app that
      // can't resolve `@pyreon/runtime-server` (e.g. a strict/isolated dep
      // layout where it's only a transitive dep) — it falls back to h().
      let ssrTemplate = false
      if (isSsr) {
        if (ssrTemplateOpt === true) {
          ssrTemplate = true
        } else if (ssrTemplateOpt === false) {
          ssrTemplate = false
        } else {
          if (ssrTemplateAuto === undefined) {
            // Probed from the PROJECT ROOT — definitionally the app — not from
            // `id`: `this.resolve` is importer-relative, and under a strict
            // dep layout a DEPENDENCY's module resolves runtime-server while the
            // app's own do not. Latching on whichever SSR module transformed
            // first would then inject an unresolvable `_ssr` import into the
            // app's modules — the 500 this gate exists to prevent.
            const resolvedRs = await this.resolve(
              '@pyreon/runtime-server',
              pathJoin(projectRoot || process.cwd(), 'package.json'),
              { skipSelf: true },
            )
            ssrTemplateAuto = resolvedRs != null
            // Dev AND build: a production build that silently falls back to
            // the slower h() walk is the case that costs the most.
            if (!ssrTemplateAuto && !ssrTemplateAutoWarned) {
              ssrTemplateAutoWarned = true
              this.warn(
                '[Pyreon] SSR compile-to-string fast path is OFF: `@pyreon/runtime-server` is not resolvable from this app. ' +
                  'Add it to your dependencies to enable the faster `_ssr` render, or pass `pyreon({ ssrTemplate: false })` to silence this. ' +
                  'Falling back to the slower h() SSR path (same HTML).',
              )
            }
          }
          ssrTemplate = ssrTemplateAuto
        }
      }

      // `templatizeComponentChildren` DEFAULTS ON. The two reasons it did not
      // are both closed: it has a byte-identical native (Rust) mirror, so it no
      // longer forces the JS backend, and it no longer costs hydration
      // retention. The second is what took the longest — an absorbed element
      // now adopts its server DOM (mount-hole adoption), and the shapes that
      // cannot adopt are no longer absorbed: the compiler takes only
      // `[element*][component+]`, whose hole runs to the element's own closing
      // tag, and bails every other shape to `h()`, which is byte-identically
      // what this option being off emits. So there is no shape it makes worse,
      // and nothing to warn about — an explicit `false` is a silent opt-out.
      const templatizeComponentChildren = options?.templatizeComponentChildren !== false

      const result = transformJSX(sourceForJsx, id, {
        ssr: isSsr,
        ...(ssrTemplate ? { ssrTemplate: true } : {}),
        ...(templatizeComponentChildren ? { templatizeComponentChildren: true } : {}),
        knownSignals,
        ...(options?.plain === true && !id.includes('/node_modules/') ? { plain: true } : {}),
        ...(collapseRocketstyle ? { collapseRocketstyle } : {}),
      })
      // Surface compiler warnings in the terminal
      for (const w of result.warnings) {
        this.warn(`${w.message} (${id}:${w.line}:${w.column})`)
      }

      chain.step(result.code, result.map)

      // ── Sanitizer auto-registration ────────────────────────────────────
      // The default innerHTML sanitizer lives behind a tree-shakeable
      // registration seam (@pyreon/runtime-dom/sanitizer). Inject the
      // side-effect import into any module whose SOURCE may pass the sanitized
      // `innerHTML` prop, so Vite apps keep zero-config semantics while apps
      // that never use it drop the ~100-tag allowlists + walker entirely.
      // (`dangerouslySetInnerHTML` is raw by design and needs no sanitizer,
      // and neither does a raw DOM assignment `el.innerHTML = ''`.)
      if (mayPassInnerHtml(syntax)) {
        // APPENDED, not prepended: an ESM import is hoisted wherever it
        // sits, and a prepend shifted every line the compiler's source map
        // describes by one — a frame then resolved to the WRONG statement.
        chain.append(`\nimport '@pyreon/runtime-dom/sanitizer';\n`)
      }

      // ── Build-only: append compiled validator verdicts (.tsx path) ──────
      // `verdictTail` is only non-empty when compileValidators is on AND
      // isBuild — so this is implicitly build-only. Appended after the JSX
      // compile so the top-level `const X` it references is already emitted.
      if (verdictTail) chain.append(verdictTail)

      // ── Dev-only transforms ────────────────────────────────────────────
      if (!isBuild) {
        // Module-scope signals keep their value across a hot reload; every
        // other reactive call gets its debug name and source location. `id`
        // is Vite's resolved module path, the same path the runtime would
        // have parsed from new Error(). Both sets of edits come from one
        // parse of the compiled code, so they are applied together.
        const compiled = readReactiveCalls(new ModuleSyntax(chain.code, id))
        const hot = componentModuleSignals(compiled)
        const named = signalNameEdits(
          chain.code,
          compiled.calls.filter((c) => !hot.some((h) => h === c)),
          id,
          (line, col) => chain.originalPosition(line, col),
        )
        const needsFooter = hot.length > 0 || EXPORT_COMPONENT_RE.test(chain.code)
        chain.edit([...hotSignalEdits(hot, id), ...named])
        if (needsFooter) chain.append(hmrFooter(id, hot.length > 0))
      }

      // One map from Vite's input to the returned code, through every pass
      // above: the compiler's own map (both backends emit one) composed with
      // the passes before and after it.
      return { code: chain.code, map: chain.map() }
    },

    // ── SSR dev middleware ───────────────────────────────────────────────────
    configureServer(server: ViteDevServer) {
      // Each server owns its timers/listener. Replacement invalidates the
      // previous generation, including an audit awaiting its module import.
      disposeDevWork?.()
      _devServer = server
      const serverRoot = projectRoot
      let disposed = false
      let auditTimer: ReturnType<typeof setTimeout> | null = null
      let contextTimer: ReturnType<typeof setTimeout> | null = null
      const onContextChange = (file: string) => {
        if (disposed || !/\.(tsx|jsx|ts|js)$/.test(file) || file.includes('node_modules')) return
        if (contextTimer) clearTimeout(contextTimer)
        contextTimer = setTimeout(() => {
          contextTimer = null
          if (!disposed) void generateProjectContext(serverRoot, () => disposed)
        }, 500)
      }
      const dispose = () => {
        if (disposed) return
        disposed = true
        if (auditTimer) clearTimeout(auditTimer)
        if (contextTimer) clearTimeout(contextTimer)
        auditTimer = contextTimer = null
        server.watcher.off('change', onContextChange)
        if (_devServer === server) _devServer = undefined
        if (disposeDevWork === dispose) disposeDevWork = undefined
      }
      disposeDevWork = dispose

      // ── Islands doctor-lite (dev-only, advisory) ─────────────────────
      // The islands audit (duplicate-name / nested-island / dead-island /
      // registry drift) historically ran only via `pyreon doctor
      // --only islands-audit` — CI-or-manual, so a broken island shipped a full
      // dev session before anyone saw the finding. Run it once on server
      // boot, deferred off the startup path, and print findings as plain
      // warnings. Advisory: any failure is swallowed (the audit must never
      // break `vite dev`).
      if (islandsEnabled) {
        auditTimer = setTimeout(() => {
          auditTimer = null
          if (disposed) return
          void (async () => {
            try {
              const { auditIslands, formatIslandAudit } = await import('@pyreon/compiler/audits')
              if (disposed) return
              const result = auditIslands(serverRoot)
              if (result.findings.length > 0) {
                // oxlint-disable-next-line no-console
                console.warn(
                  `\n[Pyreon islands] ${result.findings.length} finding(s) — \`pyreon doctor --only islands-audit\` for details:\n` +
                    formatIslandAudit(result),
                )
              }
            } catch {
              /* advisory only */
            }
          })()
        }, 1_000)
      }

      // Generate .pyreon/context.json for AI tools on dev server start, and
      // regenerate it (debounced) on file changes.
      if (projectContextEnabled) {
        void generateProjectContext(serverRoot, () => disposed)
        server.watcher.on('change', onContextChange)
      }

      // LPIH auto-bridge — accepts POST /__pyreon_lpih__ from the browser
      // client and atomically writes the cache file the LSP auto-discovers.
      // Registered BEFORE the SSR middleware so it short-circuits and never
      // falls through to handleSsrRequest.
      if (lpihEnabled) {
        registerLpihMiddleware(server, projectRoot, lpihUserCfg)
      }

      if (!ssrConfig) return

      // Return a function so the middleware runs AFTER Vite's built-in middleware
      // (static files, HMR, etc.) — only handle requests that Vite doesn't serve.
      return () => {
        server.middlewares.use(async (req, res, next) => {
          if (req.method !== 'GET') return next()
          const url = askedAddress(req)
          if (isAssetRequest(withoutBase(url, server.config.base))) return next()

          try {
            await _handleSsrRequest(server, ssrConfig.entry, url, req, res, next)
          } catch (err) {
            server.ssrFixStacktrace(err as Error)
            next(err)
          }
        })
      }
    },

    // ── LPIH auto-bridge client injection ────────────────────────────────────
    transformIndexHtml(html: string, ctx?: IndexHtmlTransformContext): string | undefined {
      // DEV-only injections. Production builds never inject either script, so
      // neither the LPIH poller nor the error-printer (nor its compiler-diagnose
      // import) ships client-side.
      if (isBuild) return undefined
      const scripts: string[] = []
      // Dev throw-time fix printer (Theme 6.1b): an inline module script whose
      // sole import is `virtual:pyreon/dev-error-printer` — the load hook wires
      // registerErrorHandler → diagnoseError. Injected FIRST so the handler is
      // registered before the app entry mounts (and thus before it can throw).
      if (devErrorPrinterEnabled) scripts.push(devErrorPrinterScriptTag(ctx?.server?.config.base ?? '/'))
      // LPIH: injects a <script type="module"> that activates devtools + polls
      // getFireSummaries() and POSTs to /__pyreon_lpih__. The dev server
      // middleware (above) writes the body to <projectRoot>/.pyreon-lpih.json
      // using @pyreon/reactivity's atomic-rename pattern. The LSP
      // auto-discovers that file (R2, #777) so the user wires NOTHING.
      if (lpihEnabled) scripts.push(buildLpihClientScript(lpihIntervalMs))
      if (scripts.length === 0) return undefined

      return html.replace('</head>', `${scripts.join('\n')}\n</head>`)
    },
  }
}

// ── AI context generation ─────────────────────────────────────────────────────

/**
 * Generate .pyreon/context.json — project map for AI coding assistants.
 * Delegates to @pyreon/compiler's unified project scanner.
 */
async function generateProjectContext(root: string, isDisposed: () => boolean): Promise<void> {
  try {
    // Lazy: the project scanner parses with the TypeScript compiler API, which
    // the plugin's static graph must not load.
    const { generateContext } = await import('@pyreon/compiler/audits')
    if (isDisposed()) return
    const context = generateContext(root)
    const outDir = pathJoin(root, '.pyreon')
    if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true })
    writeFileSync(pathJoin(outDir, 'context.json'), JSON.stringify(context, null, 2), 'utf-8')
  } catch {
    // Silently fail — context generation is best-effort
  }
}

// ── HMR injection ─────────────────────────────────────────────────────────────

/**
 * Detect whether the module exports any component-like functions
 * (uppercase first letter — standard convention for JSX components).
 */
const EXPORT_COMPONENT_RE =
  /export\s+(?:default\s+)?(?:function\s+([A-Z]\w*)|const\s+([A-Z]\w*)\s*[=:])/

/**
 * The HMR footer of a module: dispose (saving module-scope signal values when
 * it has any), then self-accept and hand the fresh module to Pyreon's HMR
 * coordinator, invalidating when nothing swapped it.
 */
function hmrFooter(moduleId: string, hasSignals: boolean): string {
  // Build the HMR footer
  const escapedId = jsStringLiteral(moduleId)
  const lines: string[] = []

  if (hasSignals) {
    lines.push(`import { __hmr_signal, __hmr_dispose } from "${HMR_RUNTIME_IMPORT}";`)
  }

  lines.push(`if (import.meta.hot) {`)

  if (hasSignals) {
    lines.push(`  import.meta.hot.dispose(() => __hmr_dispose(${escapedId}));`)
  }

  // Self-accept the module, then drive Pyreon's HMR coordinator.
  //
  // The OLD code emitted a bare `import.meta.hot.accept()` (no callback):
  // Vite re-evaluated the module but NOTHING re-rendered the mounted tree,
  // AND the self-accept suppressed Vite's full-reload fallback — so a
  // component/JSX edit produced a silently-stale UI until a MANUAL refresh.
  //
  // Now: the accept callback hands the FRESH module namespace Vite already
  // re-evaluated straight to `globalThis.__pyreon_hmr_swap__` (registered
  // by `@pyreon/router` in a dev browser — zero import coupling, same
  // pattern as the perf-harness counter sink), keyed by THIS module's id.
  // The coordinator finds every active matched route record whose lazy
  // `_hmrId` matches and swaps in the new component, re-rendering ONLY
  // that subtree IN PLACE (no page reload → `__pyreon_hmr_registry__`
  // survives → `__hmr_signal` restores module-scope signal values).
  //
  // Using the namespace Vite passes (not a re-run of the lazy thunk)
  // sidesteps the stale-`?t=` trap: the dynamic-import thunk lives in the
  // virtual routes module, which is NOT invalidated when this leaf route
  // self-accepts — re-importing it would return the OLD module.
  //
  // `__pyreon_hmr_swap__` returns falsy when the edit was outside the
  // active route tree (nested non-route component, unrelated route,
  // signal-only module) OR no coordinator is registered (plain
  // `@pyreon/runtime-dom` app, or module loaded before any router
  // mounted). Then `import.meta.hot.invalidate()` → Vite propagates → an
  // AUTOMATIC full reload. Either way the user never refreshes by hand.
  lines.push(`  import.meta.hot.accept((__m) => {`)
  lines.push(`    const __s = globalThis.__pyreon_hmr_swap__;`)
  lines.push(`    if (typeof __s === "function" && __m && __s(${escapedId}, __m)) return;`)
  lines.push(`    import.meta.hot.invalidate();`)
  lines.push(`  });`)
  lines.push(`}`)

  return `\n\n${lines.join('\n')}\n`
}

// ── Compat attribute transforms ──────────────────────────────────────────────

// ── Helpers ───────────────────────────────────────────────────────────────────

function getExt(id: string): string {
  const clean = id.split('?')[0] ?? id
  const dot = clean.lastIndexOf('.')
  return dot >= 0 ? clean.slice(dot) : ''
}

/** Skip Vite-handled asset requests (CSS, images, HMR, etc.) */
function isAssetRequest(url: string): boolean {
  return (
    url.startsWith('/@') || // @vite/client, @id, @fs, etc.
    url.startsWith('/__') || // __open-in-editor, etc.
    url.includes('/node_modules/') ||
    /\.(css|js|ts|tsx|jsx|json|ico|png|jpg|jpeg|gif|svg|woff2?|ttf|eot|map)(\?|$)/.test(url)
  )
}

// ── HMR runtime source (served as virtual module) ─────────────────────────────
//
// Inlined here so it's available without a filesystem read. This is the
// compiled-to-JS version of hmr-runtime.ts — kept in sync manually.

// ─── Cross-module signal auto-call helpers ──────────────────────────────────

/**
 * One spelling for a module, whether its path comes from Vite or from the
 * prescan's own walk: without the query (`?v=…`, `?t=…`) and with forward
 * slashes, as Vite writes a path on Windows too.
 */
function normalizeModuleId(id: string): string {
  const queryIndex = id.indexOf('?')

  return (queryIndex >= 0 ? id.slice(0, queryIndex) : id).replaceAll('\\', '/')
}

/**
 * Is this id the file itself? `?v=…` and `?t=…` only tell one version from
 * another. Any other query names a module of its own that is made from the
 * file: `store.ts?raw` exports the file's text, and `?url` and `?worker` an
 * address. It says nothing about the exports and islands of the file.
 */
function isFileItself(id: string): boolean {
  const query = id.split('?')[1]

  return !query || query.split('&').every((q) => /^[vt]=/.test(q))
}

// ─── Island declaration scanner ────────────────────────────────────────────

/**
 * One island() call site discovered in source.
 *
 * `loaderAbsPath` is the dynamic-import target resolved relative to the
 * source file where the call was written. Vite's resolver finds the actual
 * file (.tsx / .jsx / .ts / .js extension auto-added) when the registry
 * module emits `() => import('<loaderAbsPath>')`.
 */
interface IslandDecl {
  name: string
  hydrate: string
  /** `undefined` when the loader does more than import a module: the registry cannot repeat it. */
  loaderAbsPath: string | undefined
}

/**
 * Every source file under `root` that the transform hook reads as well, for the
 * boot-time prescans (signal exports, `island()` declarations). ONE walker for both —
 * they were duplicated, and a fix landed in one of them and not the other.
 *
 * `lib`/`dist`/`build` are skipped ONLY as a package's BUILD OUTPUT
 * (`isBuildOutput`). Skipping every directory of
 * that name at any depth made `src/lib/store.ts` (the `$lib` / shadcn
 * convention) invisible: its exported signal then rendered as its own
 * function SOURCE, non-reactively, in every importer, because a plain `.ts`
 * store had no other path into the registry. `node_modules` and dot-dirs
 * are skipped everywhere.
 *
 * `skipDirs` (paths relative to `root`) is the build output the Vite config declares or an
 * earlier build of this project wrote (`build-output-dirs.ts`). The names
 * above only cover the default layout; a custom `build.outDir` (`dist-ssr`,
 * `out`, `.output/public`) is known only from there. Reading it as source put
 * a server bundle's `island()` calls into the CLIENT islands registry.
 *
 * A link is followed to where it leads, because that path is the module's id
 * in Vite (`keepsLinks` is Vite's `resolve.preserveSymlinks`). Under any other
 * path nobody finds what the prescan has recorded.
 */
function collectSourceFiles(
  root: string,
  skipDirs: ReadonlySet<string>,
  keepsLinks: boolean,
): string[] {
  const files = new Set<string>()
  const walked = new Set<string>()
  function walk(dir: string): void {
    // A link may lead back to a folder above it, or to one that is walked anyway.
    if (walked.has(dir)) return
    walked.add(dir)
    let entries: Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return // permission error / race — skip the directory
    }
    const names = entries.map((entry) => entry.name)
    for (const entry of entries) {
      const { name } = entry
      if (name.startsWith('.') || name === 'node_modules' || isBuildOutput(dir, name, names)) continue
      try {
        const written = pathJoin(dir, name)
        const isLink = entry.isSymbolicLink()
        const full = isLink && !keepsLinks ? realpathSync(written) : written
        if ((isLink ? statSync(full) : entry).isDirectory()) {
          if (!skipDirs.has(pathRelative(root, full))) walk(full)
        } else if (/\.(?:m?[jt]s|[jt]sx|pyreon)$/.test(full)) {
          files.add(full)
        }
      } catch {
        /* unreadable entry */
      }
    }
  }
  walk(root)

  return [...files]
}

/**
 * Put the islands of every source file into the registry before the first
 * module is transformed, because the browser may ask for the registry first.
 * `island-calls.ts` says what counts and how an island is called.
 *
 * Left to a manual `hydrateIslands({ … })`:
 *   - a loader that is a variable or does more than import: `island(load, …)`,
 *     `island(() => import('./x').then((m) => m.X), …)`. The build says so.
 *   - a name that is a variable: `island(…, { name: NAME })`
 */
function prescanIslandDeclarations(
  files: readonly string[],
  root: string,
  registry: Map<string, IslandDecl[]>,
): void {
  for (const file of files) {
    try {
      const module = new ModuleSyntax(readFileSync(file, 'utf-8'), file)
      recordIslands(islandCalls(module, root), file, registry)
    } catch {
      /* read error */
    }
  }
}

/**
 * Put a file's islands into the registry, instead of the ones it had before.
 * Returns whether that changed anything.
 *
 * An island whose name is not written down is left out: nothing here can tell
 * what the page will ask for. `hydrateIslands({ … })` takes it.
 */
function recordIslands(
  calls: readonly IslandCall[],
  filePath: string,
  registry: Map<string, IslandDecl[]>,
): boolean {
  if (!isFileItself(filePath)) return false
  const decls: IslandDecl[] = []
  for (const { name, hydrate, source } of calls) {
    if (!name) continue
    const path = source?.startsWith('.') ? resolveRelative(filePath, source) : source
    decls.push({ name, hydrate, loaderAbsPath: path && normalizeModuleId(path) })
  }
  // PR-S12: return whether the registry actually changed so the caller
  // can decide whether to invalidate downstream consumers (the
  // `virtual:pyreon/islands-registry` virtual module). Without change
  // detection, every transform call would invalidate the virtual module
  // even when no island declarations changed — slow and noisy.
  const key = normalizeModuleId(filePath)
  const existing = registry.get(key)
  const changed = !islandDeclsEqual(existing, decls.length > 0 ? decls : undefined)
  if (decls.length > 0) {
    registry.set(key, decls)
  } else {
    // Clean up if file no longer declares islands (e.g. after edit)
    registry.delete(key)
  }

  return changed
}

/** PR-S12: structural equality check for IslandDecl arrays. */
function islandDeclsEqual(a: IslandDecl[] | undefined, b: IslandDecl[] | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const ai = a[i]!
    const bi = b[i]!
    if (ai.name !== bi.name || ai.hydrate !== bi.hydrate || ai.loaderAbsPath !== bi.loaderAbsPath) {
      return false
    }
  }

  return true
}

/**
 * Resolve a dynamic-import specifier to an absolute path, mirroring how Node
 * / Vite resolve `import('./X')` from the source file's directory.
 */
function resolveRelative(fromFile: string, relPath: string): string {
  return pathJoin(dirname(fromFile), relPath)
}

/**
 * Render the auto-generated `virtual:pyreon/islands-registry` source. Emits:
 *
 *   export const __pyreonIslandRegistry = {
 *     Counter:   () => import('/abs/path/to/components/Counter'),
 *     IdleClock: () => import('/abs/path/to/components/IdleClock'),
 *     // never-strategy islands deliberately omitted
 *   }
 *
 * `hydrate: 'never'` islands are skipped — registering a loader for them
 * would defeat the strategy by pulling the component module into the
 * client bundle graph. `hydrateIslandsAuto()` short-circuits never-islands
 * at runtime regardless; emitting here would still create the dynamic-
 * import chunk.
 *
 * Duplicate `name` across declarations: the LAST one wins. Documented as
 * an anti-pattern (caught by the planned `pyreon doctor --only islands-audit`).
 */
function renderIslandsRegistry(registry: Map<string, IslandDecl[]>, enabled: boolean): string {
  if (!enabled) {
    return [
      `// pyreon plugin: islands feature is disabled (pyreon({ islands: false })).`,
      `// hydrateIslandsAuto() will throw at runtime — re-enable via vite.config.ts`,
      `// or use manual hydrateIslands({ ... }) instead.`,
      `export const __pyreonIslandRegistry = {};`,
      `export const __pyreonIslandsEnabled = false;`,
    ].join('\n')
  }
  const entries: string[] = []
  const seen = new Set<string>()
  // Deterministic order: sort by name for stable output / predictable HMR.
  const all = Array.from(registry.values()).flat()
  all.sort((a, b) => a.name.localeCompare(b.name))
  for (const { name, hydrate, loaderAbsPath } of all) {
    if (hydrate === 'never' || !loaderAbsPath) continue
    if (seen.has(name)) continue
    seen.add(name)
    entries.push(`  ${jsStringLiteral(name)}: () => import(${jsStringLiteral(loaderAbsPath)}),`)
  }

  return [
    `// Auto-generated by @pyreon/vite-plugin (islands: true). Do not edit.`,
    `// Sourced from island() declarations in your project. Never-strategy`,
    `// islands are intentionally omitted — registering a loader for them`,
    `// would defeat the zero-JS contract.`,
    `export const __pyreonIslandRegistry = {`,
    ...entries,
    `};`,
    `export const __pyreonIslandsEnabled = true;`,
  ].join('\n')
}

/**
 * Pre-scan all source files in the project for signal exports.
 *
 * Called from `buildStart` so the registry is fully populated before any
 * transforms run. This solves the build ordering problem where component.tsx
 * is transformed before store.ts — without pre-scanning, the registry would
 * be empty and imported signals would not be auto-called.
 */
function prescanSignalExports(
  files: readonly string[],
  registry: Map<string, ReadonlySet<string>>,
): void {
  for (const file of files) {
    try {
      const code = readFileSync(file, 'utf-8')
      recordSignalExports(new ModuleSyntax(code, file), registry)
    } catch {
      /* read error */
    }
  }
}

/** Keep the registry entry of a module in step with what it exports now. */
function recordSignalExports(
  syntax: ModuleSyntax,
  registry: Map<string, ReadonlySet<string>>,
): void {
  if (!isFileItself(syntax.id)) return
  const id = normalizeModuleId(syntax.id)
  const names = exportedSignals(syntax)
  if (names.size > 0) registry.set(id, names)
  else registry.delete(id)
}

/** The module id an import source resolves to, as the registry spells it. */
async function resolveModuleId(
  source: string,
  importer: string,
  pluginCtx: {
    resolve: (
      id: string,
      importer?: string,
      options?: { skipSelf: boolean },
    ) => Promise<{ id: string } | null>
  },
  resolveCache: Map<string, string | null>,
): Promise<string | null> {
  const cacheKey = `${importer}::${source}`
  if (resolveCache.has(cacheKey)) return resolveCache.get(cacheKey) ?? null
  let resolvedId: string | null = null
  try {
    const resolved = await pluginCtx.resolve(source, importer, { skipSelf: true })
    resolvedId = resolved?.id ? normalizeModuleId(resolved.id) : null
  } catch {
    /* resolve error */
  }
  resolveCache.set(cacheKey, resolvedId)

  return resolvedId
}

const HMR_RUNTIME_SOURCE = `
const REGISTRY_KEY = "__pyreon_hmr_registry__";

function getRegistry() {
  if (!globalThis[REGISTRY_KEY]) {
    globalThis[REGISTRY_KEY] = new Map();
  }
  return globalThis[REGISTRY_KEY];
}

const moduleSignals = new Map();

export function __hmr_signal(moduleId, name, signalFn, initialValue) {
  const registry = getRegistry();
  const saved = registry.get(moduleId);
  const value = saved?.has(name) ? saved.get(name) : initialValue;
  const s = signalFn(value, { name: name });

  let mod = moduleSignals.get(moduleId);
  if (!mod) {
    mod = { entries: new Map() };
    moduleSignals.set(moduleId, mod);
  }
  mod.entries.set(name, s);

  return s;
}

export function __hmr_dispose(moduleId) {
  const mod = moduleSignals.get(moduleId);
  if (!mod) return;

  const registry = getRegistry();
  const saved = new Map();
  for (const [name, s] of mod.entries) {
    saved.set(name, s.peek());
  }
  registry.set(moduleId, saved);
  moduleSignals.delete(moduleId);
}
`
