/**
 * A real Vite dev server (middleware mode) with zero-content, for the dev
 * config-load tests. Each sentinel scenario lives in its own test FILE: Node
 * evaluates a `lib/` ESM module once per process, so a second scenario in the
 * same worker would not see a package register again.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'
import { _resetSentinel } from '@pyreon/reactivity/internal'
import type { Plugin, ViteDevServer } from 'vite'
import { createServer } from 'vite'
import { afterEach, beforeEach } from 'vitest'
import content from '../plugin'

let dir: string
let server: ViteDevServer | undefined

/** Register the per-test setup (fresh sentinel, temp app root) in the calling test file. */
export function useDevApp(): void {
  beforeEach(async () => {
  _resetSentinel()
  await fs.mkdir(path.join(process.cwd(), 'src', 'tests', '__tmp__'), { recursive: true })
  dir = await fs.mkdtemp(path.join(process.cwd(), 'src', 'tests', '__tmp__', 'dev-shared-'))
  })

  afterEach(async () => {
    await server?.close()
    server = undefined
    _resetSentinel()
    await fs.rm(dir, { recursive: true, force: true })
  })
}

export const appDir = (): string => dir

export const GOOD = "import { defineConfig } from '@pyreon/zero-content'\nexport default defineConfig({ collections: { docs: { type: 'pages', schema: {} } } })\n"
export const WITH_APP_PLUGIN = "import meta from 'virtual:site-meta'\nexport default { collections: { [meta.name]: { type: 'pages', schema: {} } } }\n"
// A syntax error: nothing of the config's graph is evaluated at dev start.
export const BROKEN = "import { defineConfig } from '@pyreon/zero-content'\nexport default defineConfig({ collections: {\n"

/** What `@pyreon/zero`'s `configureServer` does: arm the one-copy allowance. */
const allowance = (enforce?: 'pre' | 'post'): Plugin => ({
  name: 'arm-allowance',
  ...(enforce ? { enforce } : {}),
  configureServer() {
    allowSecondCopyOfRegistered()
  },
})

/** An app plugin the config's graph needs: a virtual module. */
const siteMeta: Plugin = {
  name: 'site-meta',
  resolveId: (id) => (id === 'virtual:site-meta' ? '\0virtual:site-meta' : null),
  load: (id) => (id === '\0virtual:site-meta' ? "export default { name: 'from-app-plugin' }" : null),
}

export async function boot(source: string, allowanceFirst: boolean) {
  await fs.writeFile(path.join(dir, 'content.config.ts'), source)
  const plugin = content({ highlight: false, compileJsx: false }) as Plugin
  const logged: string[] = []
  server = await createServer({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    // The app's SSR graph resolves `@pyreon/*` from source, as a workspace
    // app (and zero's own `ssr.noExternal`) does.
    resolve: { conditions: ['bun'] },
    ssr: { noExternal: [/@pyreon\//], resolve: { conditions: ['bun'], externalConditions: ['bun'] } },
    plugins: allowanceFirst ? [allowance('pre'), siteMeta, plugin] : [siteMeta, plugin, allowance()],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    customLogger: {
      info: () => {},
      warn: (m: string) => logged.push(m),
      warnOnce: (m: string) => logged.push(m),
      error: (m: string) => logged.push(m),
      clearScreen: () => {},
      hasErrorLogged: () => false,
      hasWarned: false,
    },
  })
  const ctx = { warn: (m: unknown) => logged.push(String(m)), error: (m: unknown) => logged.push(String(m)) }
  const collections = async () =>
    (await (plugin.load as (this: unknown, id: string) => Promise<string>).call(ctx, '\0virtual:zero-content/collections')) ?? ''
  const edit = async (file: string, src: string) => {
    await fs.writeFile(path.join(dir, file), src)
    await (plugin.handleHotUpdate as (this: unknown, c: unknown) => Promise<unknown>).call(ctx, {
      file: path.join(dir, file),
      modules: [],
      server,
      read: async () => src,
      timestamp: Date.now(),
    })
  }
  // What a page render does: import the package through the app's SSR graph.
  const renderImport = () => server!.ssrLoadModule('@pyreon/zero-content')

  return { logged, collections, edit, renderImport }
}

export const loadFailures = (logged: string[]) => logged.filter((m) => m.includes('Failed to load content config'))

