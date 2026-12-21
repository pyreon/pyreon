import { answer, PATHS } from './guarded-route-hydration.answer'
import { SERVER } from './guarded-route-hydration.fixture'

// #5262: the server answers that the Chromium test hydrates are exactly what
// the real handler sends, in string and stream mode. A page whose route has
// guards the server approved carries `__pyreonApproved` in its loader-data
// blob; a page without guards does not (nothing changes for it).
describe('createHandler: the pinned answers of guarded routes (#5262)', () => {
  for (const mode of ['string', 'stream'] as const) {
    for (const path of PATHS) {
      test(`${mode} ${path}`, async () => {
        expect(await answer(path, mode)).toEqual({ blob: undefined, ...SERVER[mode][path] })
      })
    }
  }

  test('a guarded page says the server approved it; an unguarded one does not', () => {
    expect(SERVER.string['/sync']!.blob).toEqual({ __pyreonApproved: true })
    expect(SERVER.string['/open']!.blob).toBeUndefined()
  })
})
