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
})
