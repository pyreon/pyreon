// The default loader cache key includes the search (query string). It used to
// be `path + params` only, so a query-only navigation (`?page=1` → `?page=2`)
// was served the cached result of `?page=1` for the loader's `gcTime`: the
// URL said page 2 and the page showed page 1's rows. A route that declares
// `validateSearch` keys on the VALIDATED search, so parameters the validator
// drops (`utm_source`) do not refetch. An explicit `loaderKey` still decides
// alone. The page stays mounted across a query-only navigation (#4814): the
// new data arrives in place through `useLoaderData()`.
import { h, onMount } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { RouterProvider, RouterView, useLoaderData } from '../index'
import { createRouter, setActiveRouter } from '../router'
import type { RouteRecord, Router, RouterInstance } from '../types'

const settle = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

let router: Router | null = null

afterEach(() => {
  router?.destroy()
  router = null
  setActiveRouter(null)
  document.body.innerHTML = ''
})

interface Probe {
  runs: string[]
  mounts: number
  shown: string[]
}

/** A `/list` route whose loader echoes the query; the page records what it shows. */
function listRoute(probe: Probe, extra: Partial<RouteRecord> = {}): RouteRecord {
  const Page = () => {
    const data = useLoaderData<{ page: string }>()
    onMount(() => {
      probe.mounts++
    })
    effect(() => {
      probe.shown.push(data().page)
    })

    return h('p', null, () => data().page)
  }

  return {
    path: '/list',
    component: Page,
    loader: async ({ query }) => {
      const page = query.page ?? '1'
      probe.runs.push(page)
      return { page }
    },
    ...extra,
  }
}

function start(routes: RouteRecord[], url: string): HTMLElement {
  window.history.replaceState(null, '', url)
  router = createRouter({ mode: 'history', routes })
  const el = document.createElement('div')
  document.body.appendChild(el)
  mount(h(RouterProvider, { router }, h(RouterView, null)), el)

  return el
}

describe('default loader key includes the search', () => {
  it('a query-only navigation runs the loader for the new query and shows its data', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    const el = start([{ path: '/', component: () => h('p', null, 'home') }, listRoute(probe)], '/')
    await router!.push('/list?page=1')
    await settle()
    await router!.push('/list?page=2')
    await settle()

    expect(probe.runs).toEqual(['1', '2'])
    expect(probe.shown.at(-1)).toBe('2')
    expect(el.querySelector('p')?.textContent).toBe('2')
    // Same record + params: kept mounted, the data arrived in place (#4814).
    expect(probe.mounts).toBe(1)

    // Back to page 1 within gcTime: served from the cache, no third run.
    await router!.push('/list?page=1')
    await settle()
    expect(probe.runs).toEqual(['1', '2'])
    expect(probe.shown.at(-1)).toBe('1')
  })

  it('the order of query parameters does not change the key', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    start([{ path: '/', component: () => h('p', null, 'home') }, listRoute(probe)], '/')
    await router!.push('/list?page=3&sort=asc')
    await router!.push('/list?sort=asc&page=3')
    await settle()
    expect(probe.runs).toEqual(['3'])
  })

  it('with validateSearch, the key is the VALIDATED search: dropped parameters do not refetch', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    const route = listRoute(probe, {
      validateSearch: (raw: Record<string, string>) => ({ page: raw.page ?? '1' }),
    })
    start([{ path: '/', component: () => h('p', null, 'home') }, route], '/')
    await router!.push('/list?page=1')
    await router!.push('/list?page=1&utm_source=newsletter')
    await settle()
    expect(probe.runs).toEqual(['1'])

    await router!.push('/list?page=2&utm_source=newsletter')
    await settle()
    expect(probe.runs).toEqual(['1', '2'])
    expect(probe.shown.at(-1)).toBe('2')
  })

  it('a validateSearch on a parent layout keys its child loaders too (leaf-to-root resolution)', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    const leaf = listRoute(probe)
    const routes: RouteRecord[] = [
      { path: '/', component: () => h('p', null, 'home') },
      {
        path: '/list',
        component: () => h('section', null, h(RouterView, null)),
        validateSearch: (raw: Record<string, string>) => ({ page: raw.page ?? '1' }),
        children: [{ ...leaf, path: '/list' }],
      },
    ]
    start(routes, '/')
    await router!.push('/list?page=1')
    await router!.push('/list?page=1&utm_source=x')
    await router!.push('/list?page=4')
    await settle()
    expect(probe.runs).toEqual(['1', '4'])
  })

  it('an explicit loaderKey is the override: a key that ignores the query keeps serving the cache', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    start(
      [{ path: '/', component: () => h('p', null, 'home') }, listRoute(probe, { loaderKey: () => 'list' })],
      '/',
    )
    await router!.push('/list?page=1')
    await router!.push('/list?page=2')
    await settle()
    expect(probe.runs).toEqual(['1'])
  })

  it('a query-less URL keeps the key it always had (path + params)', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    start([{ path: '/', component: () => h('p', null, 'home') }, listRoute(probe)], '/')
    await router!.push('/list')
    await settle()
    expect([...(router as RouterInstance)._loaderCache.keys()]).toEqual(['/list:{}'])
    await router!.push('/list?b=2&a=1')
    await settle()
    expect([...(router as RouterInstance)._loaderCache.keys()]).toEqual(['/list:{}', '/list:{}?a=1&b=2'])
  })
})
