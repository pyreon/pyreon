/** The server renders the page when its loader returned nothing (#5408), and tells the browser so. */
import { h } from '@pyreon/core'
import { RouterView, type RouteRecord } from '@pyreon/router'
import { describe, expect, it } from 'vitest'
import { createHandler } from '../handler'

const template =
  '<html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const App = () => h(RouterView, null)

async function get(mode: 'string' | 'stream', record: Partial<RouteRecord>) {
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
  const routes: RouteRecord[] = [{ path: '/a', component: () => h('p', null, 'THE PAGE'), ...record }]
  const res = await createHandler({ App, routes, mode, template })(new Request('http://x.test/a'))
  const html = await res.text()

  return {
    status: res.status,
    shows: ['THE PAGE', 'ERROR PAGE', 'LOADING'].filter((t) => html.includes(t)),
    blob: html.match(/__PYREON_LOADER_DATA__=(.*?)<\/script>/)?.[1],
  }
}

describe.each(['string', 'stream'] as const)('mode %s', (mode) => {
  it.each<[string, Partial<RouteRecord>]>([
    ['an errorComponent', { errorComponent: () => h('p', null, 'ERROR PAGE') }],
    ['a pendingComponent', { pendingComponent: () => h('p', null, 'LOADING') }],
    ['neither', {}],
  ])('a loader or server loader that returns nothing renders the page, with %s', async (_, extra) => {
    const expected = { status: 200, shows: ['THE PAGE'], blob: '{"__pyreonEmpty":["/a"]}' }
    expect(await get(mode, { loader: async () => {}, ...extra })).toEqual(expected)
    expect(await get(mode, { serverLoader: async () => {}, ...extra })).toEqual(expected)
  })
})
