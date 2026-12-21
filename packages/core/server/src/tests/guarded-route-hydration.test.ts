import { answer, PATHS } from './guarded-route-hydration.answer'
import { SERVER } from './guarded-route-hydration.fixture'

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

  test('only the page with a loader has a blob, and it holds the loader data only', () => {
    for (const mode of ['string', 'stream'] as const) {
      const withBlob = Object.entries(SERVER[mode]).filter(([, a]) => a.blob !== undefined)
      expect(withBlob).toEqual([['/loaded', expect.objectContaining({ blob: { '/loaded': 'from the loader' } })]])
    }
  })
})
