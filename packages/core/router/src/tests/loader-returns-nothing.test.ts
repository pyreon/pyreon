/**
 * A loader that returns nothing HAS loaded (#5408): it may only fill a query
 * cache. The page renders and `useLoaderData()` is `undefined`. The error page
 * is for a loader that failed, the loading page for one that still runs.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRouter, RouterProvider, RouterView, useLoaderData } from '../index'
import { hydrateLoaderData, prefetchLoaderData, serializeLoaderData, stringifyLoaderData } from '../loader'
import { setActiveRouter } from '../router'
import { serverData } from '../server-data'
import type { RouteRecord, RouterInstance } from '../types'

const settle = (ms = 15) => new Promise<void>((r) => setTimeout(r, ms))

const Page = () => {
  const data = useLoaderData()

  return h('p', null, () => `PAGE ${String(data())}`)
}

const Failed = () => h('p', null, 'ERROR PAGE')
const Loading = () => h('p', null, 'LOADING')

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
  setActiveRouter(null)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

function open(routes: RouteRecord[], url = '/', hydrate?: unknown) {
  const router = createRouter({ routes: [{ path: '/', component: () => h('p', null, 'HOME') }, ...routes], url }) as RouterInstance
  if (hydrate) hydrateLoaderData(router, hydrate)
  const el = document.createElement('div')
  document.body.appendChild(el)
  const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
  cleanups.push(() => {
    unmount()
    router.destroy()
  })

  return { router, text: () => el.textContent }
}

const page = (extra: Partial<RouteRecord>): RouteRecord => ({ path: '/a', component: Page, ...extra })

const boundaries: [string, Partial<RouteRecord>][] = [
  ['an errorComponent', { errorComponent: Failed }],
  ['a pendingComponent', { pendingComponent: Loading, pendingMs: 0, pendingMinMs: 0 }],
  ['neither', {}],
]

for (const [name, boundary] of boundaries) {
  describe(`a loader that returns nothing, with ${name}`, () => {
    it('client navigation, and again from the cache', async () => {
      const loader = vi.fn(async () => {})
      const { router, text } = open([page({ loader, ...boundary })])
      await router.push('/a')
      await settle()
      expect(text()).toBe('PAGE undefined')
      await router.push('/')
      await router.push('/a')
      await settle()
      expect(text()).toBe('PAGE undefined')
      expect(loader).toHaveBeenCalledTimes(1)
    })

    it('after a prefetch', async () => {
      const loader = vi.fn(async () => {})
      const { router, text } = open([page({ loader, prefetchLoader: true, ...boundary })])
      await prefetchLoaderData(router, '/a')
      await router.push('/a')
      await settle()
      expect(text()).toBe('PAGE undefined')
      expect(loader).toHaveBeenCalledTimes(1)
    })

    it('staleWhileRevalidate', async () => {
      const { router, text } = open([page({ loader: async () => {}, staleWhileRevalidate: true, ...boundary })])
      for (const path of ['/a', '/', '/a']) {
        await router.push(path)
        await settle()
      }
      expect(text()).toBe('PAGE undefined')
    })

    it('data that becomes nothing on revalidate()', async () => {
      let answer: string | undefined = 'one'
      const { router, text } = open([page({ loader: async () => answer, ...boundary })])
      await router.push('/a')
      await settle()
      expect(text()).toBe('PAGE one')
      answer = undefined
      await router.revalidate()
      await settle()
      expect(text()).toBe('PAGE undefined')
    })

    it('a server loader: the answer leaves it out', async () => {
      vi.stubGlobal('fetch', async () => Response.json({ data: {} }))
      const { router, text } = open([page({ hasServerLoader: true, serverData: serverData(), ...boundary })])
      await router.push('/a')
      await settle()
      expect(text()).toBe('PAGE undefined')
    })

    it('a loader that failed still shows no page data', async () => {
      const loader = async () => {
        throw new Error('boom')
      }
      const { router, text } = open([page({ loader, ...boundary })])
      await router.push('/a')
      await settle()
      expect(router._loaderData.has(router.currentRoute().matched[0]!)).toBe(false)
      expect(text()).toBe(name === 'an errorComponent' ? 'ERROR PAGE' : 'PAGE undefined')
    })
  })
}

it('a page opened at its URL leaves its loading page when the loader returns nothing', async () => {
  const { text } = open([page({ loader: () => settle(5), ...boundaries[1]![1] })], '/a')
  expect(text()).toBe('LOADING')
  await settle(30)
  expect(text()).toBe('PAGE undefined')
})

describe('nested routes', () => {
  it('a layout and its page, both with nothing', async () => {
    const child: RouteRecord = page({ loader: async () => {}, errorComponent: Failed })
    const layout: RouteRecord = {
      path: '/a',
      component: () => {
        const data = useLoaderData()

        return h('div', null, () => `LAYOUT ${String(data())} `, h(RouterView, null))
      },
      loader: async () => {},
      errorComponent: Failed,
      children: [child],
    }
    const { router, text } = open([layout])
    await router.push('/a')
    await settle()
    expect(text()).toBe('LAYOUT undefined PAGE undefined')
  })
})

describe('the transfer to the browser', () => {
  /** The data of `chain` through the page's text into another router. */
  function transfer(paths: string[], data: unknown[]) {
    const chain = () => {
      const records = paths.map((path): RouteRecord => ({ path, component: Page }))
      records.forEach((r, i) => i > 0 && (records[i - 1]!.children = [r]))
      return records
    }
    const url = `/${paths.at(-1)!.replace(/^\//, '')}`
    const make = (records: RouteRecord[]) => createRouter({ routes: [records[0]!], url }) as RouterInstance
    const from = chain()
    const server = make(from)
    expect(server.currentRoute().matched).toEqual(from)
    from.forEach((r, i) => server._loaderData.set(r, data[i]))
    const to = chain()
    const client = make(to)
    hydrateLoaderData(client, JSON.parse(stringifyLoaderData(serializeLoaderData(server))))
    const got = to.map((r) => (client._loaderData.has(r) ? client._loaderData.get(r) : 'NOT LOADED'))

    return got
  }

  it('nothing arrives as nothing, next to data that arrives as data', () => {
    expect(transfer(['/a', '/a', '/a'], [undefined, 'nested', undefined])).toEqual([undefined, 'nested', undefined])
  })

  it('null, false, 0 and an empty string stay what they are', () => {
    expect(transfer(['/a', '/a', '/a', '/a'], [null, false, 0, ''])).toEqual([null, false, 0, ''])
  })

  for (const [name, boundary] of boundaries) {
    it(`the hydrated page starts as the page, with ${name}`, async () => {
      const loader = vi.fn(async () => {})
      const { text } = open([page({ loader, ...boundary })], '/a', { __pyreonEmpty: ['/a'] })
      await settle()
      expect(text()).toBe('PAGE undefined')
      expect(loader).not.toHaveBeenCalled()
    })
  }
})
