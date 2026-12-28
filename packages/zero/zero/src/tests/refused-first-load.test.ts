/**
 * @vitest-environment happy-dom
 *
 * The cases, and why: `core/server/src/tests/refused-first-load.cases.ts`.
 */
import { vi } from 'vitest'
import { type PageCode, refusedFirstLoadSuite } from '../../../../core/server/src/tests/refused-first-load.cases'
import { startClient } from '../client'

const code = vi.hoisted((): PageCode => ({ arrives: async () => {} }))

vi.mock('@pyreon/router', async (original) => {
  const router = await original<typeof import('@pyreon/router')>()

  return {
    ...router,
    lazyGuardNotFoundPages: (load) => router.lazyGuardNotFoundPages(async () => (await code.arrives(), load())),
  } satisfies typeof router
})

refusedFirstLoadSuite('@pyreon/zero startClient', (routes) => startClient({ routes }), code)
