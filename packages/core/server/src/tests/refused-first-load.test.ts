/**
 * @vitest-environment happy-dom
 *
 * The cases, and why: `core/server/src/tests/refused-first-load.cases.ts`.
 */
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { vi } from 'vitest'
import { type PageCode, refusedFirstLoadSuite } from './refused-first-load.cases'
import { startClient } from '../client'

const code = vi.hoisted((): PageCode => ({ arrives: async () => {} }))

vi.mock('@pyreon/router', async (original) => {
  const router = await original<typeof import('@pyreon/router')>()

  return {
    ...router,
    lazyGuardNotFoundPages: (load) => router.lazyGuardNotFoundPages(async () => (await code.arrives(), load())),
  } satisfies typeof router
})

refusedFirstLoadSuite('@pyreon/server startClient', (routes) => startClient({ App: () => h(RouterView, null), routes }), code)
