/**
 * `revalidate` has ONE meaning at both levels, in every topology (#5083
 * review 4): `N` s, `0` = never cached, `false` = until explicitly
 * revalidated. A route's own `export const revalidate` (`meta.revalidate`)
 * wins over the app's `revalidate`, also when a `createISRHandler` wraps
 * `createServer` (the server's cache front records how it resolves routes).
 *
 * Matrix: route {none, 0, 30, false} × app {0, 60, false} × three topologies
 * × {default, sharedCache}.
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { afterEach, describe, expect, it } from 'vitest'
import { createServer } from '../entry-server'
import { createISRHandler } from '../isr'

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- only the declared pages are requested
const routes: RouteRecord[] = [
  { path: '/plain', component: () => h('p', null, 'plain') },
  { path: '/r0', component: () => h('p', null, 'r0'), meta: { revalidate: 0 } },
  { path: '/r30', component: () => h('p', null, 'r30'), meta: { revalidate: 30 } },
  { path: '/rf', component: () => h('p', null, 'rf'), meta: { revalidate: false } },
]

const ROUTE: Record<string, number | false | undefined> = { '/plain': undefined, '/r0': 0, '/r30': 30, '/rf': false }

const g = globalThis as { __ZERO_SERVER_CONFIG__?: unknown }

afterEach(() => {
  delete g.__ZERO_SERVER_CONFIG__
})

type Make = (isr: Record<string, unknown>) => (req: Request) => Promise<Response>

const TOPOLOGIES: Array<[string, Make]> = [
  ['zero handler (built config)', (isr) => {
    g.__ZERO_SERVER_CONFIG__ = { mode: 'isr', ssr: { mode: 'string' }, isr }
    return createServer({ routes })
  }],
  ['createServer({ config })', (isr) => createServer({ routes, config: { mode: 'isr', ssr: { mode: 'string' }, isr: isr as never } })],
  ['createISRHandler(createServer(...))', (isr) => createISRHandler(createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } } }), isr as never)],
]

/** What two GETs must answer, from the effective window. */
function expected(route: number | false | undefined, app: number | false, shared: boolean): string[][] {
  const effective = route ?? app
  if (effective === 0) return [['BYPASS', 'private, no-cache'], ['BYPASS', 'private, no-cache']]
  // A never-stale page is shared for a fixed window: the app's positive revalidate, else 60 s.
  const appWindow = typeof app === 'number' && app > 0 ? app : 60
  const window = effective === false ? appWindow : effective
  const cc = shared ? `public, max-age=0, s-maxage=${window}` : 'private, no-cache'

  return [['MISS', cc], ['HIT', cc]]
}

describe.each(TOPOLOGIES)('%s', (_name, make) => {
  for (const shared of [false, true]) {
    for (const app of [0, 60, false] as const) {
      it.each(Object.keys(ROUTE))(`app revalidate ${String(app)}${shared ? ' + sharedCache' : ''}: %s`, async (path) => {
        const s = make({ revalidate: app, ...(shared ? { sharedCache: {} } : {}) })
        const seen: string[][] = []
        for (let i = 0; i < 2; i++) {
          const res = await s(new Request(`http://localhost${path}`))
          await res.text()
          seen.push([res.headers.get('x-isr-cache') ?? '-', res.headers.get('cache-control') ?? '-'])
        }
        expect(seen).toEqual(expected(ROUTE[path], app, shared))
      })
    }
  }
})
