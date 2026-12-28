/**
 * Compile-time contract of `revalidateHandler`: `onRevalidate` is required and
 * returns what happened, and the result fits an API route.
 *
 * Typechecked via `tsconfig.types-tests.json` (the package `typecheck` script).
 */
import type { ApiHandler } from '../api-routes'
import type { PagePurges } from '../isr'
import { revalidateHandler } from '../revalidate-handler'

// Never invoked: these only have to compile, or to fail.
function contract(server: PagePurges): ApiHandler[] {
  // @ts-expect-error `onRevalidate` is required
  revalidateHandler({})
  // @ts-expect-error it returns nothing, so nobody knows what happened
  revalidateHandler({ onRevalidate: () => {} })
  // @ts-expect-error the same for a promise of nothing
  revalidateHandler({ onRevalidate: async () => {} })
  // @ts-expect-error `revalidateAll` does not say whether the page was there
  revalidateHandler({ onRevalidate: () => server.revalidateAll() })

  return [
    revalidateHandler({ onRevalidate: (path) => server.revalidateNow(path) }),
    revalidateHandler({ onRevalidate: (path) => server.revalidateTag(path) }),
    revalidateHandler({ onRevalidate: () => fetch('https://example.com', { method: 'POST' }) }),
    revalidateHandler({ onRevalidate: () => true }),
    revalidateHandler({
      onRevalidate: (path, { prerendered }) => (prerendered ? fetch('https://example.com') : server.revalidateNow(path)),
    }),
  ]
}

describe('the type contract of revalidateHandler', () => {
  it('compiles (the assertion is the typecheck)', () => {
    expect(typeof contract).toBe('function')
  })
})
