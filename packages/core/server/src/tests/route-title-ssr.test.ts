// @vitest-environment node
/** `meta.title` in the HTML of the server: an entry of the head at the place of the route's component (see `route-title.test.ts`). */
import type { ComponentFn } from '@pyreon/core'
import { h, lazy, Suspense } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { notFound, type RouteRecord, RouterView } from '@pyreon/router'
import { describe, expect, it, vi } from 'vitest'
import { createHandler } from '../handler'
import { CASES, nameOf, routesOf, titleOf } from './route-title-cases'

const App: ComponentFn = () => h(RouterView, null)

async function get(routes: RouteRecord[], path: string, mode: 'string' | 'stream' = 'string'): Promise<string> {
  const answer = createHandler({ App, routes, mode, template: '<html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div></body></html>' })

  return (await answer(new Request(`http://localhost${path}`))).text()
}

const titlesIn = (html: string): (string | undefined)[] => [...html.matchAll(/<title>(.*?)<\/title>/g)].map(([, title]) => title)

describe.each(['string', 'stream'] as const)('the title of a page (%s)', (mode) => {
  it.each(['at once', 'lazy'] as const)('is said by the innermost of its routes, layouts and `useHead()` (a page that is there %s)', async (how) => {
    const wrong: string[] = []
    for (const one of CASES) {
      const titles = titlesIn(await get(routesOf(one, how), '/page', mode))
      const expected = titleOf(one)
      if (titles.join() !== (expected ?? '')) wrong.push(`${nameOf(one)}: ${titles.join()} instead of ${expected}`)
    }
    expect(wrong).toEqual([])
  })

  it('of a page whose loader finds nothing is the one of the page that shows instead', async () => {
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: () => h('main', null, h(RouterView, null)),
        meta: { title: 'Shop' },
        notFoundComponent: () => h('p', null, 'nothing here'),
        children: [{ path: '/item', component: () => h('p', null, 'ITEM'), meta: { title: 'Item' }, loader: async () => notFound() }],
      },
    ]
    const html = await get(routes, '/item', mode)
    expect([html.includes('nothing here'), titlesIn(html)]).toEqual([true, ['Shop']])
  })
})

it('a stream: an async layout, and a part of the page that comes late and says a title of its own', async () => {
  const Late = lazy(async () => {
    await new Promise((r) => setTimeout(r, 10))

    return {
      default: () => {
        useHead({ title: 'Late' })

        return h('p', null, 'LATE')
      },
    }
  })
  const say = () => {
    useHead({ title: 'Site', titleTemplate: '%s | Site' })

    return h('main', null, h(RouterView, null))
  }
  const children: RouteRecord[] = [
    { path: '/a', component: () => h('p', null, 'A'), meta: { title: 'A' } },
    { path: '/b', component: () => h('div', null, h(Suspense, { fallback: h('i', null, 'wait') }, h(Late as ComponentFn, null))), meta: { title: 'B' } },
  ]
  const slow = async () => {
    await new Promise((r) => setTimeout(r, 2))

    return say()
  }
  expect(await get([{ path: '/', component: slow as unknown as ComponentFn, children }], '/a', 'stream')).toContain('A | Site')
  const html = await get([{ path: '/', component: say, children }], '/b', 'stream')
  expect(titlesIn(html)).toEqual(['B | Site'])
  expect(html).toContain('LATE')
  // The browser gets the later one with the part that says it.
  expect(html.slice(html.indexOf('</title>'))).toContain('Late | Site')
})

it('in development, a title that has the text of the template already is reported once, with its route', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const Layout = () => {
    useHead({ titleTemplate: '%s | Acme' })

    return h('main', null, h(RouterView, null))
  }
  const page = () => h('p', null, 'x')
  const routes: RouteRecord[] = [
    {
      path: '/',
      component: Layout,
      children: [
        { path: '/pricing', component: page, meta: { title: 'Pricing | Acme' } },
        { path: '/about', component: page, meta: { title: 'About' } },
      ],
    },
  ]
  await get(routes, '/about')
  expect(warn).not.toHaveBeenCalled()
  expect(titlesIn(await get(routes, '/pricing'))).toEqual(['Pricing | Acme | Acme'])
  await get(routes, '/pricing')
  expect(warn.mock.calls.map(([text]) => String(text))).toEqual([expect.stringContaining('"/pricing"')])
  warn.mockRestore()
})
