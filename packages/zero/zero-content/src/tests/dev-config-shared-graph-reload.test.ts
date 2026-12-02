/**
 * The broken-then-fixed sequence of `dev-config-shared-graph.test.ts`, in its
 * own file (a fresh process: see the harness). A config with a syntax error
 * at dev start loads nothing; `@pyreon/zero`'s allowance is armed; the fix
 * reloads the config while the server runs. The reload must load the
 * package where the app's SSR graph does, or the app's first page that
 * reaches it fails with "Multiple instances".
 */
import { describe, expect, it } from 'vitest'
import { boot, BROKEN, GOOD, loadFailures, useDevApp } from './_dev-shared-graph-harness'

useDevApp()

describe('dev: a config fixed while the server runs', () => {
  it('a config that is broken at dev start and fixed while the server runs', async () => {
    const h = await boot(BROKEN, false)
    expect(loadFailures(h.logged)).toHaveLength(1)
    await h.edit('content.config.ts', GOOD)
    expect(await h.collections()).toContain('"docs": {')
    await expect(h.renderImport()).resolves.toBeDefined()
  }, 60_000)
})
