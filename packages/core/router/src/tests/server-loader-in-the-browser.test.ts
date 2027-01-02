/** Only a server runs a `serverLoader`: in development the browser says so when a route record has one and no `loader`. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveRoute } from '../match'
import type { RouteRecord } from '../types'

const Page = () => null
const load = async () => 'data'

/** What the console says about `record` when the routes are first asked. */
function saidOf(record: Partial<RouteRecord>): string[] {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  resolveRoute('/', [{ path: '/orders', component: Page, ...record }])

  return error.mock.calls.map(([text]) => String(text))
}

afterEach(() => void vi.restoreAllMocks())

describe('a `serverLoader` on a route record in the browser', () => {
  it('is named, with the way to write it', () => {
    const said = saidOf({ serverLoader: load })
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('The `serverLoader` of "/orders" does not run in the browser')
    expect(said[0]).toContain('Write `loader`.')
  })

  it('in a nested route, too', () => {
    expect(saidOf({ children: [{ path: 'open', component: Page, serverLoader: load }] })).toEqual([expect.stringContaining('The `serverLoader` of "open"')])
  })

  it.each<[string, Partial<RouteRecord>]>([
    ['a `loader`', { loader: load }],
    ['both: the browser runs the `loader`', { loader: load, serverLoader: load }],
    ["zero's mark of a server loader", { hasServerLoader: true }],
    ['a record of zero for the server, which has the mark and the function', { hasServerLoader: true, serverLoader: load }],
  ])('nothing is said about %s', (_, record) => {
    expect(saidOf(record)).toEqual([])
  })
})
