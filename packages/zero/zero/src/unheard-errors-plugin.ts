import { inspect } from 'node:util'
import type { Plugin, ResolvedConfig } from 'vite'
import { reportUnheardErrors } from './adapters/unheard-errors'
import { declareDevParity } from './dev-parity'

/**
 * Dev: an error in a promise that nothing waits for is written to the terminal
 * and the dev server goes on, as the servers of a build do. Not in middleware
 * mode: that process belongs to the program that started Vite (vitest, a server
 * of the app's own).
 */
export function unheardErrorsPlugin(): Plugin {
  // By config, because a restart starts the new server before it closes the old one.
  const running = new WeakMap<ResolvedConfig, () => void>()
  const plugin: Plugin = {
    name: 'pyreon-zero-unheard-errors',
    apply: 'serve',
    configureServer(server) {
      if (server.config.server.middlewareMode) return
      const stop = reportUnheardErrors((error) => {
        if (error instanceof Error) server.ssrFixStacktrace(error)
        server.config.logger.error(`[Pyreon] An error in a promise that nothing waited for:\n${inspect(error)}`, { timestamp: true })
      })
      running.set(server.config, stop)
    },
    // Vite calls it when a dev server closes.
    buildEnd() {
      const config = this.environment.getTopLevelConfig()
      running.get(config)?.()
      running.delete(config)
    },
  }

  return declareDevParity(plugin, { devOnly: 'the servers that a build writes for Node, Bun and Deno report these errors themselves' })
}
