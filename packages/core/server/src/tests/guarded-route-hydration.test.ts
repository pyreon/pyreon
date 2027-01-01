import { createHandler } from '../handler'
import { answer, PATHS } from './guarded-route-hydration.answer'
import { App, ran, routes, SERVER, SESSION } from './guarded-route-hydration.fixture'

// #5262: the server answers that the Chromium tests hydrate are exactly what
// the real handler sends, in string and stream mode. The loader-data blob
// carries loader data only: nothing in the page can tell the browser that a
// route is approved (the browser's own guards decide, #5108).
describe('createHandler: the pinned answers of guarded routes (#5262)', () => {
  for (const mode of ['string', 'stream'] as const) {
    for (const path of PATHS) {
      test(`${mode} ${path}`, async () => {
        expect(await answer(path, mode)).toEqual({ blob: undefined, ...SERVER[mode][path] })
      })
    }
  }

  test('only a page with a loader has a blob, and it holds the loader data only', () => {
    for (const mode of ['string', 'stream'] as const) {
      const withBlob = Object.entries(SERVER[mode]).filter(([, a]) => a.blob !== undefined)
      expect(withBlob).toEqual([
        ['/loaded', expect.objectContaining({ blob: { '/loaded': 'from the loader' } })],
        ['/account/orders', expect.objectContaining({ blob: { '/account': 'Ada' } })],
      ])
    }
  })

  test.each(['string', 'stream'] as const)('%s: what middleware wrote to ctx.data is nowhere in the answer (#5350)', async (mode) => {
    ran.length = 0
    const res = await createHandler({ App, routes, mode })(new Request('http://localhost/account/orders'))
    const headers = JSON.stringify([...res.headers])
    expect(await res.text()).not.toContain(SESSION)
    expect(headers).not.toContain(SESSION)
    // The page itself could read it there.
    expect(ran.filter((e) => !e.includes(':effect'))).toEqual([
      'account-middleware',
      'account-guard',
      'account-loader',
      'account:setup',
      'orders:setup',
      `orders-data {"ranOn":"server","session":"${SESSION}"}`,
    ])
  })
})
