import type { Adapter, AdapterBuildOptions, AdapterRevalidateResult } from '../types'
import { serverSnippet, writeSecurityHeadersFile } from './host-headers'
import { materialize } from './stage'

/**
 * Static adapter — just copies the client build output.
 * Used with SSG mode where all pages are pre-rendered at build time.
 *
 * The files get a `_headers` with the security headers, and the build prints
 * them for nginx and Caddy, which do not read that file.
 *
 * **SSG mode (PR J)**: `outDir` already IS the dist directory the SSG plugin
 * produced, so nothing is copied. The static adapter is the canonical
 * zero-overhead deploy target for pure-static sites.
 *
 * **SSR and ISR mode**: copies clientOutDir → outDir. Every page must be a file
 * (`renderMode: 'ssg'`, or `'spa'` for the client shell), because nothing else
 * can answer its URL. The build fails and names the others (`filesOnly`).
 */
export function staticAdapter(): Adapter {
  return {
    name: 'static',
    filesOnly: true,
    async build(options: AdapterBuildOptions) {
      // SSG dist is already at outDir — nothing to copy.
      // The zero SSR plugin passes clientOutDir === outDir — the client build
      // already wrote everything to outDir, so `materialize` no-ops. When a
      // caller passes a distinct clientOutDir it falls through to a copy.
      if (options.kind !== 'ssg') await materialize(options.clientOutDir, options.outDir)
      await writeSecurityHeadersFile({ dir: options.outDir, config: options.config, assetsDir: options.assetsDir, dialect: 'portable' })
      const snippet = serverSnippet(options.config)
      // oxlint-disable-next-line no-console
      if (snippet !== null) console.log(snippet)
    },
    async revalidate(_path: string): Promise<AdapterRevalidateResult> {
      // A page on a static host is a file: only a new deployment changes it.
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          '[Pyreon] staticAdapter.revalidate() is a no-op — a page on a static host is a file, so only a new deployment changes it. Start one when the content changes.',
        )
      }
      return { accepted: false }
    },
  }
}
