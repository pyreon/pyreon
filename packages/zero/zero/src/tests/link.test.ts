import { h } from '@pyreon/core'
import * as router from '@pyreon/router'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import * as zeroLink from '../link'

describe("@pyreon/zero's link", () => {
  it("is the router's: one implementation decides navigation, active state, prefetch and safe URLs", () => {
    expect(zeroLink.Link).toBe(router.Link)
    expect(zeroLink.useLink).toBe(router.useLink)
    expect(Object.keys(zeroLink).sort()).toEqual(['Link', 'useLink'])
  })

  it('the SSR string (what SSG writes to disk) carries the base', async () => {
    const app = router.createRouter({ routes: [{ path: '/about', component: () => null }], mode: 'history', base: '/docs/', url: '/about' })
    const html = await renderToString(h(router.RouterProvider, { router: app }, h(zeroLink.Link, { to: '/about' }, 'go')))
    expect(html).toContain('href="/docs/about"')
  })
})
