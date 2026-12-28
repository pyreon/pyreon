/**
 * Which `pyreon()` options cross into the nested SSR/SSG sub-build.
 *
 * ── The bug this closes ───────────────────────────────────────────────────
 *
 * `mode: 'ssg' | 'ssr' | 'isr'` runs a nested Vite build over the same user
 * source. It cannot forward the outer `pyreon` plugin INSTANCE — a second
 * `configResolved` on the same object rewrites captured output paths, which is
 * why `RE_ADDED_PLUGIN_NAMES` filters it out (`ssr-build-shared.ts`). So the
 * inner chain constructs a fresh one, and for a long time did it as a bare
 * `pyreon()`: every transform option the user set applied to the client graph
 * and silently did NOT apply to the SSR graph.
 *
 * `ssrTemplate` is the sharpest case. It shapes only the SSR emit, so the SSR
 * pass is the one place it does anything — and the one place it was dropped.
 * `pyreon({ ssrTemplate: false })` in an SSG app was a no-op, which is not a
 * theory: `@pyreon/loom`'s static-site build hit it and had to carry a comment
 * saying so.
 *
 * ── Why an explicit split, not "forward everything" ───────────────────────
 *
 * Blind forwarding breaks the build. `ssr: { entry }` makes the plugin's
 * `config()` return `build.rollupOptions.input = entry`, and a plugin's
 * `config()` return BEATS the inline `build({ … })` argument in Vite's merge
 * order (the PR #1395 trap, documented at the `innerZeroConfig` site). The
 * inner build would compile the user's own server entry instead of the
 * synthetic one zero wrote, in a directory zero controls. So the set has to be
 * chosen, and each choice has to be justified.
 *
 * ── Why a Record, not a list ──────────────────────────────────────────────
 *
 * An allowlist array reproduces the bug on the next option: whoever adds one
 * to `PyreonPluginOptions` gets a silent non-forward, exactly the failure mode
 * above (`.agents/rules/anti-patterns.md`, "gate input list is a silent-hole
 * generator"). `Record<keyof Required<PyreonPluginOptions>, …>` makes a missing
 * key a TYPECHECK ERROR and an unknown key a typecheck error too, so a new
 * option cannot be added without classifying it. The default stops being
 * "silently inherit the wrong thing" and becomes "the build won't compile until
 * you decide".
 */
import type { PyreonPluginApi, PyreonPluginOptions } from '@pyreon/vite-plugin'
import type { Plugin } from 'vite'

/**
 * Per-option decision. `Record` over `keyof Required<…>` is load-bearing: it is
 * what forces a new option to be classified rather than silently dropped.
 *
 * `forward` — the option shapes how USER SOURCE is transformed, so the inner
 * build has to agree with the outer or the two graphs compile differently.
 *
 * `drop` — the option describes the OUTER build's shape or the dev server, and
 * would either mis-steer the sub-build or do nothing in it.
 */
export const INNER_PYREON_OPTION_DISPOSITION: Record<
  keyof Required<PyreonPluginOptions>,
  'forward' | 'drop'
> = {
  /** Import aliasing (`react` → `@pyreon/react-compat`). The SSR pass compiles
   *  the same imports; without it they resolve differently or not at all. */
  compat: 'forward',
  /** Shapes only the SSR emit — the whole reason this module exists. */
  ssrTemplate: 'forward',
  /** Island discovery + the registry virtual module. The SSR graph renders the
   *  island markers, so it must see the same declarations. */
  islands: 'forward',
  /** Injects imports into user `.tsx`. Same files, so same injection. */
  jsxAutoImport: 'forward',
  /** Build-only source rewrites; the SSR graph should carry them too. */
  compileValidators: 'forward',
  optimizeValidators: 'forward',
  /** Which modules the JSX transform touches. The SSR graph compiles the same
   *  files, so an app that opted a module in (or out) must see the same
   *  decision on both passes. */
  include: 'forward',
  exclude: 'forward',
  /** Project-wide Plain Mode changes what a component COMPILES to (props
   *  destructuring becomes live). The SSR pass must agree, or the server
   *  renders a snapshot the client then disagrees with — a hydration split. */
  plain: 'forward',

  /** DROP — the plugin's `config()` would set `build.rollupOptions.input` to
   *  the user's server entry, replacing zero's synthetic one. A plugin's
   *  `config()` return beats the inline `build({ … })` arg, so this does not
   *  merely add an entry: it takes over the sub-build. */
  /** CLIENT emit only — the compiler ignores it under `ssr: true` (both
   *  backends gate on `!ssr`), so the inner SSR sub-build gets nothing from it
   *  and forwarding it would be a no-op that still has to be reasoned about at
   *  every read. Same reasoning as `collapse`, which is also a client-only
   *  build-time transform. (This entry previously ALSO cited the compiler
   *  falling back to its JS backend while the option was on — that is no longer
   *  true; the option has a byte-identical native mirror and costs nothing
   *  extra to compile. The client-only argument is the one that still holds.) */
  templatizeComponentChildren: 'drop',
  ssr: 'drop',
  /** DROP — collapse is CLIENT-graph-only by design (gated `isBuild && !isSsr`
   *  in the plugin), so it would no-op here anyway; and it spawns its own
   *  nested Vite SSR build to resolve wrappers, which is not something to start
   *  from inside a nested build for zero gain. */
  collapse: 'drop',
  /** The inner build gets the ANSWER of the outer one (`outerTold`). The option only tells its check of the finished
   *  files whose word that was, so that an error names the right cause. */
  users: 'forward',
  /** DROP — dev-server-only injection. A build never injects the LPIH bridge. */
  lpih: 'drop',
  /** DROP — dev-only throw-time script injection. */
  devErrorPrinter: 'drop',
  /** DROP — dev-server-only project map; a build never writes it. */
  projectContext: 'drop',
}

const FORWARDED = Object.freeze(
  (Object.keys(INNER_PYREON_OPTION_DISPOSITION) as Array<keyof PyreonPluginOptions>).filter(
    (k) => INNER_PYREON_OPTION_DISPOSITION[k] === 'forward',
  ),
)

/**
 * Read the outer `pyreon` plugin's options off a resolved plugin array.
 *
 * Matched by plugin NAME (`pyreon` — the plugin's name, not the package's) and
 * read from its `api`. Returns `{}` when the plugin is absent or predates the
 * `api` field: a bare-`pyreon()` inner build is exactly the old behaviour, so
 * the fallback is the status quo rather than a throw.
 */
export function readOuterPyreonOptions(
  plugins: readonly Plugin[] | undefined,
): PyreonPluginOptions {
  const opts = outerPyreonApi(plugins)?.pyreonOptions

  return typeof opts === 'object' && opts !== null ? opts : {}
}

function outerPyreonApi(plugins: readonly Plugin[] | undefined): Partial<PyreonPluginApi> | undefined {
  for (const p of plugins ?? []) {
    if (typeof p !== 'object' || p === null || p.name !== 'pyreon') continue
    const api: unknown = p.api
    if (typeof api === 'object' && api !== null) return api
  }

  return undefined
}

/**
 * What the browser build before it was told about the app (`users`): the inner
 * build is told the same, so a layout is rendered alike on both sides.
 */
export function outerTold(plugins: readonly Plugin[] | undefined): Record<string, string> {
  return outerPyreonApi(plugins)?.told ?? {}
}

/**
 * The subset of `outer` that may cross into the nested build.
 *
 * Only keys the user actually SET are copied — an explicit `undefined` is left
 * out so the inner plugin applies its own default rather than seeing a present
 * key whose value is `undefined` (the repo runs `exactOptionalPropertyTypes`,
 * and the two are not the same thing).
 */
export function pickInnerPyreonOptions(outer: PyreonPluginOptions): PyreonPluginOptions {
  const inner: Record<string, unknown> = {}
  for (const key of FORWARDED) {
    const value = outer[key]
    if (value !== undefined) inner[key] = value
  }
  return inner as PyreonPluginOptions
}

/** Convenience: read the outer options off a plugin array and pick the subset. */
export function innerPyreonOptions(plugins: readonly Plugin[] | undefined): PyreonPluginOptions {
  return pickInnerPyreonOptions(readOuterPyreonOptions(plugins))
}
