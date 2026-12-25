/**
 * Dev loads `content.config.*` through the SAME loader as the build (a Vite
 * module runner with zero-content's `.cjs` support), at dev start and on
 * every reload. Dev used the dev server's `ssrLoadModule`, which never saw
 * the `.cjs` support: a config importing `./h.cjs` built fine and failed in
 * dev with "module is not defined" (every collection empty), and a `.mjs`
 * config loaded at dev start broke on its first edit.
 *
 * A reload is triggered by an edit to the config OR to any file it loaded
 * (an imported module, a `.cjs` file, a file reached only through
 * `require()`), and the dev server's watcher is told about those files.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { Plugin, ViteDevServer } from 'vite'
import { createServer } from 'vite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import content from '../plugin'

let dir: string
let server: ViteDevServer | undefined

beforeEach(async () => {
  await fs.mkdir(path.join(process.cwd(), 'src', 'tests', '__tmp__'), { recursive: true })
  dir = await fs.mkdtemp(path.join(process.cwd(), 'src', 'tests', '__tmp__', 'dev-config-'))
})

afterEach(async () => {
  await server?.close()
  server = undefined
  await fs.rm(dir, { recursive: true, force: true })
})

const CONFIG_SOURCE = {
  'content.config.ts': "import h from './h.cjs'\nimport { suffix } from './lib/suffix'\nexport default { collections: { [h.name + suffix]: { type: 'pages', schema: {} } } }\n",
  'content.config.mjs': "import h from './h.cjs'\nimport { suffix } from './lib/suffix.mjs'\nexport default { collections: { [h.name + suffix]: { type: 'pages', schema: {} } } }\n",
} as const

async function boot(configName: keyof typeof CONFIG_SOURCE) {
  await fs.mkdir(path.join(dir, 'lib'), { recursive: true })
  await fs.writeFile(path.join(dir, 'lib', configName.endsWith('.ts') ? 'suffix.ts' : 'suffix.mjs'), "export const suffix = '-a'\n")
  await fs.writeFile(path.join(dir, 'inner.cjs'), "module.exports = 'v1'\n")
  await fs.writeFile(path.join(dir, 'h.cjs'), "module.exports = { name: require('./inner.cjs') }\n")
  await fs.writeFile(path.join(dir, configName), CONFIG_SOURCE[configName])
  const plugin = content({ highlight: false, compileJsx: false }) as Plugin
  const logged: string[] = []
  // Runs before zero-content's configureServer: record what the watcher is told.
  const watched: string[] = []
  const spy: Plugin = {
    name: 'watcher-spy',
    enforce: 'pre',
    configureServer(s) {
      const realAdd = s.watcher.add.bind(s.watcher)
      s.watcher.add = ((paths: string | readonly string[]) => {
        watched.push(...(typeof paths === 'string' ? [paths] : paths))
        return realAdd(paths)
      }) as typeof s.watcher.add
    },
  }
  server = await createServer({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    plugins: [spy, plugin],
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
  const edit = async (file: string, source: string) => {
    await fs.writeFile(path.join(dir, file), source)
    await (plugin.handleHotUpdate as (this: unknown, c: unknown) => Promise<unknown>).call(ctx, {
      file: path.join(dir, file),
      modules: [],
      server,
      read: async () => source,
      timestamp: Date.now(),
    })
  }

  /**
   * An edit whose reload is NOT awaited, so the next one overlaps it. The write
   * IS awaited: two writes in flight to one file can land in either order.
   */
  const editNoWait = async (file: string, source: string) => {
    await fs.writeFile(path.join(dir, file), source)
    const reload = (plugin.handleHotUpdate as (this: unknown, c: unknown) => Promise<unknown>).call(ctx, {
      file: path.join(dir, file),
      modules: [],
      server,
      read: async () => source,
      timestamp: Date.now(),
    })

    return { reload }
  }

  return { logged, watched, collections, edit, editNoWait }
}

describe.each(['content.config.ts', 'content.config.mjs'] as const)('dev loads %s like the build', (configName) => {
  it('loads a .cjs import at dev start', async () => {
    const h = await boot(configName)
    // Vite calls configureServer during createServer; the dev-start load
    // runs there (`.ts`) or at configResolved (`.mjs`).
    expect(h.logged.filter((m) => m.includes('Failed to load content config'))).toEqual([])
    expect(await h.collections()).toContain('"v1-a": {')
  }, 60_000)

  it('reloads on an edit to the config, to an imported module and to a file reached only through require()', async () => {
    const h = await boot(configName)
    // The watcher learned the config's dependency files.
    for (const f of ['h.cjs', 'inner.cjs']) expect(h.watched, f).toContain(path.join(dir, f))
    await h.edit('inner.cjs', "module.exports = 'v2'\n")
    expect(await h.collections()).toContain('"v2-a": {')
    const suffixFile = configName.endsWith('.ts') ? 'lib/suffix.ts' : 'lib/suffix.mjs'
    await h.edit(suffixFile, "export const suffix = '-b'\n")
    expect(await h.collections()).toContain('"v2-b": {')
    await h.edit(configName, CONFIG_SOURCE[configName].replace("h.name + suffix", "'edited-' + h.name"))
    expect(await h.collections()).toContain('"edited-v2": {')
    expect(h.logged.filter((m) => m.includes('Failed to load content config'))).toEqual([])
  }, 60_000)

  it('overlapping reloads (two quick edits) adopt the latest config', async () => {
    const h = await boot(configName)
    const first = await h.editNoWait('inner.cjs', "module.exports = 'v2'\n")
    const second = await h.editNoWait('inner.cjs', "module.exports = 'v3'\n")
    await Promise.all([first.reload, second.reload])
    expect(await h.collections()).toContain('"v3-a": {')
    expect(h.logged.filter((m) => m.includes('Failed to load content config'))).toEqual([])
  }, 60_000)
})
