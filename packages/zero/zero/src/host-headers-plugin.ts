/**
 * The security headers of a build no adapter writes them for: a `mode: 'spa'`
 * build (it has no post-step), and `vite preview`, which serves the files of
 * any build as a host would.
 */
import type { Plugin } from 'vite'
import { resolveAdapter } from './adapters'
import { serverSnippet, vercelJsonNote, writeSecurityHeadersFile } from './adapters/host-headers'
import { declareDevParity } from './dev-parity'
import { matchesProxyContext } from './proxy-context'
import { resolveSecurity } from './security-headers'
import type { ZeroConfig } from './types'
import { addConfigHeaders } from './vite-answer-headers'
import { lastStep, writtenOutput } from './written-output'

export function hostHeadersPlugin(config: ZeroConfig): Plugin {
  let build: { root: string; outDir: string; assetsDir: string } | undefined
  const output = writtenOutput()

  const plugin: Plugin = {
    name: 'pyreon-zero-host-headers',
    async configResolved(resolved) {
      if (resolved.command !== 'build' || resolved.build.ssr || config.mode !== 'spa') return
      const { resolve } = await import('node:path')
      build = {
        root: resolved.root,
        outDir: resolve(resolved.root, resolved.build.outDir),
        assetsDir: resolved.build.assetsDir,
      }
    },
    configurePreviewServer(server) {
      const plan = resolveSecurity(config)
      const proxied = Object.keys(server.config.preview.proxy ?? {})
      server.middlewares.use((req, res, next) => {
        if (!matchesProxyContext(req.url ?? '/', proxied)) addConfigHeaders(plan, req, res)
        next()
      })
    },
    writeBundle: output.written,
    closeBundle: {
      order: 'post',
      sequential: true,
      handler: lastStep(async () => {
        if (!output.take() || build === undefined) return
        const { root, outDir, assetsDir } = build
        const adapter = resolveAdapter(config).name
        const note =
          adapter === 'vercel' ? await vercelJsonNote(config, root) : adapter === 'static' ? serverSnippet(config) : null
        // oxlint-disable-next-line no-console
        if (note !== null) console.log(note)
        if (adapter === 'vercel') return
        await writeSecurityHeadersFile({
          dir: outDir,
          config,
          assetsDir,
          dialect: adapter === 'cloudflare' ? 'cloudflare' : 'portable',
          projectRoot: root,
          singlePage: true,
        })
      }),
    },
  }

  // A SPA's host sends them from the file `closeBundle` writes; for the other
  // modes the adapters and runners do (`resolveSecurity` is the one owner).
  return declareDevParity(plugin, { build: 'closeBundle' })
}
