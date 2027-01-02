// @vitest-environment node
/**
 * The first page loads its own data in a browser only (#5466). On a server a
 * host runs the loaders with `preloadRoute()`; nothing else starts one.
 */
import { h } from '@pyreon/core'
import { createRouter, preloadRoute, type Router, type RouteRecord, RouterProvider, RouterView, serializeLoaderData, useLoaderData, useRouter } from '@pyreon/router'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it, vi } from 'vitest'
import { createHandler } from '../handler'

const settle = (ms = 10) => new Promise<void>((r) => setTimeout(r, ms))

const Page = () => {
  const data = useLoaderData()

  return h('p', null, () => `PAGE ${String(data())}`)
}

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
const create = (record: Partial<RouteRecord>) => createRouter({ routes: [{ path: '/a', component: Page, ...record }], url: '/a' })
const render = (router: Router) => renderToString(h(RouterProvider, { router }, h(RouterView, null)))

describe('on a server', () => {
  it('neither createRouter(), isReady(), preloadComponents() nor a render starts a loader', async () => {
    const loader = vi.fn(async () => 1)
    const router = create({ loader, beforeEnter: () => true })
    await router.isReady()
    await router.preloadComponents('/a')
    expect(await render(router)).toContain('PAGE undefined')
    await settle()
    expect(loader).not.toHaveBeenCalled()
  })

  it('preloadRoute() runs it once', async () => {
    const loader = vi.fn(async () => 1)
    const router = create({ loader })
    await preloadRoute(router, '/a')
    expect(await render(router)).toContain('PAGE 1')
    await settle()
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it.each(['string', 'stream'] as const)('no `afterEach` runs: it belongs to the page that a browser shows (%s)', async (mode) => {
    const hook = vi.fn()
    const App = () => {
      useRouter().afterEach(hook)

      return h(RouterView, null)
    }
    const routes = [{ path: '/a', component: Page, loader: async () => 1 }, { path: '*', component: () => h('p', null, 'nothing here') }]
    const answer = createHandler({ App, mode, routes })
    expect(await (await answer(new Request('http://localhost/a'))).text()).toContain('PAGE 1')
    expect(await (await answer(new Request('http://localhost/b'))).text()).toContain('nothing here')
    await settle()
    expect(hook).not.toHaveBeenCalled()
  })

  it('a loader that fails rejects the whole page; what a host still sends says nothing of the error', async () => {
    const router = create({
      loader: async () => {
        throw new Error('the password of the database')
      },
    })
    await expect(preloadRoute(router, '/a')).rejects.toThrow('the password')
    // The browser finds no data for it, and loads it.
    expect(serializeLoaderData(router as never)).toEqual({})
  })
})
