import { expect, it, vi } from 'vitest'

vi.mock('../verify/request-guard', () => {
  throw new Error('the request guard was loaded')
})

/**
 * A component file may import `@pyreon/atlas`, and `atlas dev` serves that file
 * to the browser. The guard is for Node: `new AsyncLocalStorage()` throws there.
 */
it('the main entry loads without the request guard', async () => {
  expect(await import('../index')).toHaveProperty('createAtlas')
})
