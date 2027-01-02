// @vitest-environment node
/** On the server a `serverLoader` runs, so nothing is said about it there (`server-loader-in-the-browser.test.ts`). */
import { expect, it, vi } from 'vitest'
import { resolveRoute } from '../match'

it('a `serverLoader` is no mistake on the server', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  resolveRoute('/orders', [{ path: '/orders', component: () => null, serverLoader: async () => 'data' }])
  expect(error).not.toHaveBeenCalled()
  error.mockRestore()
})
