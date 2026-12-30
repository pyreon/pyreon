/**
 * What of the app's Vite config counts in a second Vite that runs without the
 * config file: the server build of `zero build`, and the loader of
 * `content.config.ts` in `@pyreon/zero-content`. One place decides it, so an app
 * that the browser build and the dev server understand builds for a server too.
 *
 * The plugins of the app cross on their own way (`pickUserPlugins`), and the
 * options of `pyreon()` too (`inner-pyreon-options.ts`).
 */
import type { ResolvedConfig, UserConfig } from 'vite'

type AppResolve = Partial<Pick<ResolvedConfig['resolve'], 'alias' | 'preserveSymlinks' | 'tsconfigPaths'>>

/**
 * How the app finds its files. Not `conditions`: a server has its own ones. A
 * config that was put together by hand may have no `resolve`.
 */
export function _appResolve({ resolve }: Partial<Pick<ResolvedConfig, 'resolve'>>): AppResolve {
  if (!resolve) return {}
  const { alias, preserveSymlinks, tsconfigPaths } = resolve

  return {
    ...(alias !== undefined && { alias }),
    ...(preserveSymlinks !== undefined && { preserveSymlinks }),
    ...(tsconfigPaths !== undefined && { tsconfigPaths }),
  }
}

/** All of it, for `buildSsrBundle`, where each option says why the two builds have to agree. `css` is the one that the app wrote. */
export const settingsForServer = (config: ResolvedConfig, css: UserConfig['css']) => ({
  base: config.base,
  env: config,
  resolve: _appResolve(config),
  ssr: config.ssr,
  publicDir: config.publicDir,
  assetsInlineLimit: config.build.assetsInlineLimit,
  assetsDir: config.build.assetsDir,
  cssTarget: config.build.cssTarget,
  cssMinify: config.build.cssMinify,
  css,
})
