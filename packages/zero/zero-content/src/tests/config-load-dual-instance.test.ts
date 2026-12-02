import { promises as fs } from 'node:fs'
import path from 'node:path'
import { registerSingleton } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import content from '../plugin'

// Dev loads `content.config.ts` through the same Vite module runner as the
// build (it used the dev server's `ssrLoadModule`, whose SSR graph evaluated a
// SECOND copy of the `@pyreon/*` packages the config imports and needed the
// sentinel's silent window). The runner leaves packages to Node, so a config
// importing `@pyreon/zero-content` normally shares this process's copy. Where
// the conditions differ (here: vitest loads `src/` through the `bun`
// condition, the runner loads `lib/`; in a `bun --bun vite` process the same)
// the config's copy is a second module record, and the load runs inside the
// sentinel's silent window so the config still loads.
const TMP = path.join(process.cwd(), 'src', 'tests', '__dual_tmp__')
let root: string
const CONFIG = { collections: { docs: { type: 'pages', path: 'src/content/docs', schema: {} } } }

beforeEach(async () => {
  root = path.join(TMP, `d-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  await fs.mkdir(path.join(root, 'src', 'content', 'docs'), { recursive: true })
  await fs.writeFile(path.join(root, 'content.config.ts'), 'export default {}')
})
afterEach(async () => {
  await fs.rm(TMP, { recursive: true, force: true })
})

describe('content.config load in dev — no second instance', () => {
  it('loads a config that imports @pyreon/zero-content', async () => {
    await fs.writeFile(
      path.join(root, 'content.config.ts'),
      `import { defineConfig } from '@pyreon/zero-content'\nexport default defineConfig(${JSON.stringify(CONFIG)})\n`,
    )
    // The instance this plugin process already holds.
    registerSingleton('@pyreon/zero-content-dual-probe', '0.0.0', 'file:///plugin-process/index.js')
    const plugin = content()
    const warnings: string[] = []
    await (plugin.configResolved as (c: unknown) => Promise<void>)({
      root, command: 'serve', base: '/', build: { outDir: 'dist' },
    } as never)
    await (plugin.configureServer as (s: unknown) => Promise<void>)({
      middlewares: { use: () => {} },
      config: { logger: { warn: (m: string) => warnings.push(m) } },
    } as never)
    expect(warnings.filter((w) => w.includes('Failed to load content config'))).toEqual([])
    const types = await fs.readFile(path.join(root, '.pyreon', 'content-types.d.ts'), 'utf8')
    expect(types).toContain('"docs"')
  }, 30_000)
})
