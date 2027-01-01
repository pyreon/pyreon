/** `createServer({ notFoundComponent })`, for an app without a `_404.tsx`: it answers for the addresses that the router has no page for. */
import { h } from '@pyreon/core'
import { RouterView, type RouteRecord } from '@pyreon/router'
import { describe, expect, it } from 'vitest'
import { createServer } from '../entry-server'

const page = (text: string) => () => h('p', null, text)

/** What zero makes of `docs/_layout.tsx`, `docs/start.tsx` and `shop/[[page]].tsx`. */
// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
const routes: RouteRecord[] = [
  { path: '/docs', component: () => h(RouterView, null), layout: true, children: [{ path: '/docs/start', component: page('Start') }] },
  { path: '/shop/:page?', component: page('Shop') },
]

const server = createServer({ routes, notFoundComponent: page('Not here') })

describe('the notFoundComponent of createServer', () => {
  it.each([
    ['/docs/start', 200, 'Start'],
    ['/shop', 200, 'Shop'],
    ['/shop/2', 200, 'Shop'],
    ['/docs', 404, 'Not here'],
    ['/docs/unknown', 404, 'Not here'],
    ['/unknown', 404, 'Not here'],
  ])('%s: %i', async (path, status, text) => {
    const answer = await server(new Request(`http://localhost${path}`))

    expect([answer.status, (await answer.text()).includes(`<p>${text}</p>`)]).toEqual([status, true])
  })
})
