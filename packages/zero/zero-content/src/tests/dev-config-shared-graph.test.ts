/**
 * In dev the config is loaded through the dev server's SSR environment, so
 * it shares module instances with the app's renderer.
 *
 * A standalone Vite runner (what a build uses) resolves packages with Node
 * conditions as externals: `@pyreon/zero-content` → `lib/index.js`. The dev
 * SSR graph resolves the same import with the app's conditions and
 * `ssr.noExternal` → `src/index.ts`. When the runner registered its copy first
 * (the config loaded after `@pyreon/zero`'s dev allowance was armed, or the
 * package was not registered when it was armed), the app's first page that
 * reached the package failed with "Multiple instances of @pyreon/zero-content
 * … A: …/lib/index.js B: …/src/index.ts". The silent window around the load
 * only hid the config's own registration; the app's copy then tripped.
 *
 * Also: a config may import an app file that needs an app plugin (here a
 * virtual module); only the dev server's pipeline has those plugins.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { appDir, boot, GOOD, loadFailures, useDevApp, WITH_APP_PLUGIN } from './_dev-shared-graph-harness'

useDevApp()

describe('dev: the config shares the app SSR graph', () => {
  it.each([
    ['the allowance armed before the config load', true],
    ['the allowance armed after the config load', false],
  ])('a page importing the package does not trip the sentinel (%s)', async (_label, allowanceFirst) => {
    const h = await boot(GOOD, allowanceFirst)
    expect(loadFailures(h.logged)).toEqual([])
    expect(await h.collections()).toContain('"docs": {')
    await expect(h.renderImport()).resolves.toBeDefined()
  }, 60_000)

  it('a config importing an app file that needs an app plugin (a virtual module) loads', async () => {
    const h = await boot(WITH_APP_PLUGIN, false)
    expect(loadFailures(h.logged)).toEqual([])
    expect(await h.collections()).toContain('"from-app-plugin": {')
  }, 60_000)

  it('fixing the module a failed load names reloads the config (its dependencies were recorded)', async () => {
    await fs.mkdir(path.join(appDir(), 'lib'), { recursive: true })
    await fs.writeFile(path.join(appDir(), 'lib', 'names.ts'), "throw new Error('names.ts is broken')\n")
    const h = await boot(
      "import { name } from './lib/names'\nexport default { collections: { [name]: { type: 'pages', schema: {} } } }\n",
      false,
    )
    expect(loadFailures(h.logged).join('\n')).toContain('names.ts is broken')
    await h.edit('lib/names.ts', "export const name = 'fixed'\n")
    expect(await h.collections()).toContain('"fixed": {')
  }, 60_000)

  it('a linked workspace package under the app root is a dependency, but only an edit to it re-evaluates it', async () => {
    // `node_modules/wspkg` → `packages/wspkg` (a workspace link resolved to
    // its real path, under the root). Editing its source SHOULD reload the
    // config (it is a file the config imports); a reload for any other edit
    // must not mark it stale.
    const pkgDir = path.join(appDir(), 'packages', 'wspkg')
    await fs.mkdir(pkgDir, { recursive: true })
    await fs.writeFile(path.join(pkgDir, 'package.json'), JSON.stringify({ name: 'wspkg', type: 'module', exports: './index.mjs' }))
    await fs.writeFile(path.join(pkgDir, 'index.mjs'), "globalThis.__zcWsEval = (globalThis.__zcWsEval ?? 0) + 1\nexport const name = 'ws-v1'\n")
    await fs.mkdir(path.join(appDir(), 'node_modules'), { recursive: true })
    await fs.symlink(pkgDir, path.join(appDir(), 'node_modules', 'wspkg'), 'dir')
    const g = globalThis as { __zcWsEval?: number }
    delete g.__zcWsEval
    const source = (suffix: string) =>
      `import { name } from 'wspkg'\nexport default { collections: { [name + '${suffix}']: { type: 'pages', schema: {} } } }\n`
    try {
      const h = await boot(source('-a'), false)
      expect(await h.collections()).toContain('"ws-v1-a": {')
      const evaluations = g.__zcWsEval
      await h.edit('content.config.ts', source('-b'))
      expect(await h.collections()).toContain('"ws-v1-b": {')
      expect(g.__zcWsEval, 'a config edit must not re-evaluate the package').toBe(evaluations)
      await h.edit('packages/wspkg/index.mjs', "globalThis.__zcWsEval = (globalThis.__zcWsEval ?? 0) + 1\nexport const name = 'ws-v2'\n")
      expect(await h.collections()).toContain('"ws-v2-b": {')
    } finally {
      delete g.__zcWsEval
    }
  }, 60_000)
})
