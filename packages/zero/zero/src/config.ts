import { _canonicalBase } from '@pyreon/server/internal'
import type { ResolvedConfig } from 'vite'
import type { I18nRoutingConfig } from './i18n-routing'
import type { ZeroConfig } from './types'
import { isRoutePath } from './route-path'

/**
 * Define a Zero configuration — a typed identity helper for building the
 * object you pass to `zero()` in `vite.config.ts`. (There is no separate
 * `zero.config.ts`; nothing reads one.)
 *
 * @example
 * import zero, { defineConfig } from "@pyreon/zero/server"
 *
 * const config = defineConfig({
 *   mode: "ssr",
 *   ssr: { mode: "stream" },
 *   port: 3000,
 * })
 *
 * export default { plugins: [pyreon(), zero(config)] }
 */
export function defineConfig(config: ZeroConfig): ZeroConfig {
  return config
}

/**
 * Detect the deploy platform from its well-known build environment
 * variables: Vercel sets `VERCEL=1`, Netlify sets `NETLIFY=true`,
 * Cloudflare Pages sets `CF_PAGES=1`. Returns null when no platform is
 * detected (local / self-hosted builds).
 */
export function detectPlatformAdapter(
  env: Record<string, string | undefined> = process.env,
): 'vercel' | 'netlify' | 'cloudflare' | null {
  if (env.VERCEL) return 'vercel'
  if (env.NETLIFY) return 'netlify'
  if (env.CF_PAGES) return 'cloudflare'

  return null
}

// Announce auto-detection once per process — resolveConfig is called from
// several plugin factories during a single build.
let _announcedAutoAdapter = false

/**
 * Zero-config adapter selection: an explicit `adapter:` always wins; when
 * omitted and the build runs ON a deploy platform, that platform's adapter
 * is used automatically (`zero()` with no adapter just works on Vercel /
 * Netlify / Cloudflare Pages); local + self-hosted builds default to node.
 */
function defaultAdapter(): NonNullable<ZeroConfig['adapter']> {
  const detected = detectPlatformAdapter()
  if (!detected) return 'node'
  if (!_announcedAutoAdapter) {
    _announcedAutoAdapter = true
    // oxlint-disable-next-line no-console
    console.log(
      `[Pyreon] Detected ${detected} build environment — using the "${detected}" adapter (set zero({ adapter }) to override).`,
    )
  }

  return detected
}

/**
 * zero works with TWO bases, and every URL it writes uses exactly one:
 *
 * - the **route base** — where the app's pages live: router links, `pushState`
 *   URLs, `__ZERO_BASE__`, redirect canonicals, i18n prefixes, the PWA
 *   manifest/scope and the server's routing. Always a root-relative path.
 * - the **asset base** — Vite's resolved `base`, where built files live:
 *   chunks, modulepreloads, CSS assets, self-hosted fonts, OG images. It may be
 *   a path, a relative `./`, or a full CDN URL.
 *
 * Precedence: `zero({ base })` is returned from zero's `config()` hook, so when
 * set it is BOTH bases. Without it, Vite's base (CLI `--base`, inline
 * `build({ base })`, `vite.config.base`) is the asset base, and also the route
 * base when it is a path; a `./` or CDN asset base leaves the route base `/`.
 *
 * The route base is in canonical form (`/caf%c3%a9/` is `/caf%C3%A9/`), as the
 * request paths it is compared with are.
 */
export function routeBaseOf(zeroBase: string | undefined, assetBase: string | undefined): string {
  if (zeroBase !== undefined) return _canonicalBase(withTrailingSlash(zeroBase))
  return assetBase !== undefined && isRoutePath(assetBase) ? _canonicalBase(withTrailingSlash(assetBase)) : '/'
}

/** The route base of a running build or dev server: the one zero compiled in, or without zero the one of Vite's base. */
export function viteRouteBase(resolved: Pick<ResolvedConfig, 'base' | 'define'>): string {
  const compiled: unknown = resolved.define?.__ZERO_BASE__

  return typeof compiled === 'string' ? JSON.parse(compiled) : routeBaseOf(undefined, resolved.base)
}

/** The languages of the app in a running build, as `zero({ i18n })` names them. */
export function viteI18n(resolved: Pick<ResolvedConfig, 'define'>): I18nRoutingConfig | undefined {
  const compiled: unknown = resolved.define?.__ZERO_SERVER_CONFIG__

  return typeof compiled === 'string' ? (JSON.parse(compiled) as ZeroConfig).i18n : undefined
}

/**
 * `/docs` → `/docs/`. A route base is a directory; Vite normalises its own base
 * the same way, so `zero({ base: '/docs' })` and Vite agree on one spelling.
 */
export function withTrailingSlash(base: string): string {
  return base.endsWith('/') ? base : `${base}/`
}

/** A Vite base that is relative to the HTML document (`./`, `''`). */
export function isRelativeBase(base: string): boolean {
  return base === '' || base.startsWith('.')
}

/** Merge user config with defaults. */
export function resolveConfig(
  userConfig: ZeroConfig = {},
): Required<Pick<ZeroConfig, 'mode' | 'port' | 'adapter' | 'entryClient'>> &
  ZeroConfig & { base: string } {
  return {
    mode: 'ssr',
    port: 3000,
    entryClient: '/src/entry-client.ts',
    ...userConfig,
    base: routeBaseOf(userConfig.base, undefined),
    adapter: userConfig.adapter ?? defaultAdapter(),
    ssr: {
      mode: 'string',
      ...userConfig.ssr,
    },
  }
}
