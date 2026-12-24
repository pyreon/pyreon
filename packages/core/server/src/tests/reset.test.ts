// @vitest-environment node
/** `resetScope('user')` on a server, in a request that is making a page: the page is not on screen, so it is made as it is. */
import { h, UserScope } from '@pyreon/core'
import { registerReset, resetScope } from '@pyreon/reactivity'
import { createRouter, prefetchLoaderData, RouterProvider, RouterView, useLoaderData } from '@pyreon/router'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { expect, it, vi } from 'vitest'

it('does not take the page apart, visit its URL again, or fail', async () => {
  const loader = vi.fn(async () => 'plans')
  const Plans = () => {
    const data = useLoaderData<string>()

    return h('p', null, () => data())
  }
  const html = await runWithRequestContext(async () => {
    const router = createRouter({
      url: '/',
      routes: [{ path: '/', component: Plans, loader }],
    })
    await prefetchLoaderData(router as never, '/')
    let done: (() => void) | undefined
    registerReset(() => new Promise<void>((resolve) => (done = resolve)))
    const reset = resetScope('user')
    const page = await renderToString(h(RouterProvider, { router }, h(UserScope, null, h('header', null, 'Shop'), h(RouterView, null))))
    await vi.waitFor(() => done!())
    await reset
    await new Promise((resolve) => setTimeout(resolve, 5))

    return page
  })
  expect(html).toContain('Shop')
  expect(html).toContain('plans')
  expect(loader).toHaveBeenCalledOnce()
})
