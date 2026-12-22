// @vitest-environment node
/**
 * A module that is first imported while a request runs: its module-level
 * `computed` has one value per request, and every page that shows it is per
 * visitor. The modules are external (`data:` URLs), so the runtime evaluates
 * them itself, in the async context it gives them; Node uses the importer's.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, lazy as lazyComponent, Suspense } from '@pyreon/core'
import { computed } from '@pyreon/reactivity'
import type { RouteRecord } from '@pyreon/router'
import { lazy as lazyRoute, RouterView, useLoaderData } from '@pyreon/router'
import { createHandler, currentRequest } from '@pyreon/server'
import { describe, expect, it } from 'vitest'
import { createISRHandler } from '../isr'

interface LateModule {
  visitor: () => string
  default: ComponentFn
}

;(globalThis as { __onePerRequest?: object }).__onePerRequest = {
  h,
  computed,
  sid: () => /sid=(\w+)/.exec(currentRequest()?.headers.get('cookie') ?? '')?.[1] ?? 'anonymous',
}

let count = 0

/** A new module on every call; importing it twice gives the same one. */
function newModule(): () => Promise<LateModule> {
  const source = `// ${++count}
    const { h, computed, sid } = globalThis.__onePerRequest
    export const visitor = computed(sid)
    export default () => h('p', null, () => visitor())`
  const url = `data:text/javascript,${encodeURIComponent(source)}`

  return () => import(/* @vite-ignore */ url) as Promise<LateModule>
}

const asyncComponent = (load: () => Promise<LateModule>): ComponentFn =>
  (async (): Promise<VNodeChild> => h((await load()).default, null)) as unknown as ComponentFn

interface Setup {
  route: RouteRecord
  middleware?: () => Promise<void>
}

const places: Record<string, () => Setup> = {
  'an async component': () => ({ route: { path: '/', component: asyncComponent(newModule()) } }),
  'a loader': () => {
    const load = newModule()
    return {
      route: {
        path: '/',
        loader: async () => (await load()).visitor(),
        component: () => {
          const data = useLoaderData<string>()
          return h('p', null, () => data())
        },
      },
    }
  },
  'a loader, shown by the page': () => {
    const load = newModule()
    return { route: { path: '/', loader: async () => void (await load()), component: asyncComponent(load) } }
  },
  'lazy()': () => {
    const Late = lazyComponent(newModule())
    return { route: { path: '/', component: () => h(Suspense, { fallback: h('i', null, 'wait') }, h(Late, null)) } }
  },
  'a lazy route': () => ({ route: { path: '/', component: lazyRoute(newModule()) } }),
  middleware: () => {
    const load = newModule()
    return {
      route: { path: '/', component: asyncComponent(load) },
      middleware: async () => void (await load()).visitor(),
    }
  },
}

describe.each(['string', 'stream'] as const)('%s', (mode) => {
  it.each(Object.keys(places))('first imported by %s', async (place) => {
    const { route, middleware } = places[place]!()
    const App: ComponentFn = () => h(RouterView, null)
    const handler = createISRHandler(
      createHandler({ App, routes: [route], mode, middleware: middleware === undefined ? [] : [middleware] }),
      { revalidate: 60, cacheKey: () => 'one' },
    )
    for (const sid of [undefined, 'alice', 'bob', undefined]) {
      const res = await handler(new Request('http://x/', sid ? { headers: { cookie: `sid=${sid}` } } : undefined))
      expect([...(await res.text()).matchAll(/<p>([^<]*)<\/p>/g)].map((m) => m[1])).toEqual([sid ?? 'anonymous'])
      expect(res.headers.get('x-isr-cache')).toBe('BYPASS')
    }
  })
})
