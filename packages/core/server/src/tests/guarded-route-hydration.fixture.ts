/**
 * #5262: one app whose routes have guards, rendered by the real server
 * (`guarded-route-hydration.test.ts` checks the HTML and loader-data blob
 * below are exactly what `createHandler` answers, in string and stream mode)
 * and hydrated in real Chromium through `@pyreon/server`'s and `@pyreon/zero`'s
 * client entries (`guarded-route-hydration.cases.ts`). `renderToString` does
 * not run in the page, so the server's answers are pinned here. Regenerate with
 * `NODE_ENV=development bun packages/core/server/src/tests/guarded-route-hydration.generate.ts`.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, onMount, onUnmount } from '@pyreon/core'
import { effect, isServer } from '@pyreon/reactivity'
import { lazy, lazySearch, RouterView, useLoaderData, useMiddlewareData } from '@pyreon/router'
import type { RouteRecord } from '@pyreon/router'

/**
 * What ran, in order: guards (`<name>-guard`), loaders (`<name>-loader`) and,
 * for each component, its setup, effect, mount (where a page would start its
 * fetches) and cleanup (`<name>:setup` …).
 */
export const ran: string[] = []

const later = <T>(ms: number, value: T): Promise<T> => new Promise((r) => setTimeout(() => r(value), ms))

/** Records everything a component does: setup, an effect, mount, cleanup. */
function lifecycle(name: string): void {
  ran.push(`${name}:setup`)
  effect(() => {
    ran.push(`${name}:effect`)
  })
  onMount(() => {
    ran.push(`${name}:mount`)
  })
  onUnmount(() => {
    ran.push(`${name}:cleanup`)
  })
}

const page =
  (name: string): ComponentFn =>
  () => {
    lifecycle(name)

    return h('section', { id: name }, h('input', { id: `${name}-q` }), h('p', null, name))
  }

const layout =
  (name: string): ComponentFn =>
  () => {
    lifecycle(name)

    return h('div', { id: name }, h(RouterView, null))
  }

const guard =
  (name: string, decide: () => boolean | string | Promise<boolean | string>) =>
  (): boolean | string | Promise<boolean | string> => {
    ran.push(`${name}-guard`)

    return decide()
  }

const Loaded: ComponentFn = () => {
  lifecycle('loaded')
  const data = useLoaderData<string>()

  return h('section', { id: 'loaded' }, h('input', { id: 'loaded-q' }), h('p', null, data))
}

/** What the server's middleware knows and no page may carry. */
export const SESSION = 'session-of-the-server'

/** A layout that shows the name its loader returned, and a page that notes what the middleware wrote. */
const Account: ComponentFn = () => {
  lifecycle('account')
  const name = useLoaderData<string>()

  return h('div', { id: 'account' }, h('b', null, name), h(RouterView, null))
}

const Orders: ComponentFn = () => {
  lifecycle('orders')
  const data = useMiddlewareData()
  effect(() => {
    ran.push(`orders-data ${JSON.stringify(data())}`)
  })

  return h('section', { id: 'orders' }, h('input', { id: 'orders-q' }))
}

const toQuery = (raw: Record<string, string>): Record<string, string> => raw

export const routes: RouteRecord[] = [
  { path: '/sync', component: page('sync'), beforeEnter: guard('sync', () => true) },
  { path: '/async', component: page('async'), beforeEnter: guard('async', () => later(50, true)) },
  // Approved on the server, decided differently in the browser (a
  // prerendered, ISR- or CDN-cached page behind a client-only guard).
  { path: '/deny', component: page('deny'), beforeEnter: guard('deny', () => isServer) },
  { path: '/deny-both', component: page('denyBoth'), beforeEnter: guard('denyBoth', () => false) },
  { path: '/deny-async', component: page('denyAsync'), beforeEnter: guard('denyAsync', () => (isServer ? true : later(30, false))) },
  { path: '/redirect', component: page('redirect'), beforeEnter: guard('redirect', () => (isServer ? true : later(30, '/login'))) },
  {
    path: '/throws',
    component: page('throws'),
    beforeEnter: guard('throws', () => {
      if (isServer) return true
      throw new Error('browser guard failed')
    }),
  },
  { path: '/never', component: page('never'), beforeEnter: guard('never', () => (isServer ? true : new Promise<boolean>(() => {}))) },
  { path: '/slow-deny', component: page('slowDeny'), beforeEnter: guard('slowDeny', () => (isServer ? true : later(60, false))) },
  {
    path: '/validate-fails',
    component: page('validateFails'),
    search: lazySearch(() =>
      isServer ? Promise.resolve(toQuery) : Promise.reject(new Error('validator chunk failed')),
    ),
  },
  { path: '/login', component: page('login') },
  {
    path: '/nested',
    component: layout('nested'),
    beforeEnter: guard('nested', () => true),
    children: [{ path: 'inner', component: page('inner'), beforeEnter: guard('inner', () => true) }],
  },
  {
    path: '/loaded',
    component: Loaded,
    beforeEnter: guard('loaded', () => true),
    loader: () => (ran.push('loaded-loader'), later(isServer ? 0 : 40, 'from the loader')),
  },
  // The steps decide, on the server and in the browser. What the page shows comes from the loader.
  {
    path: '/account',
    component: Account,
    middleware: (ctx) => {
      ran.push('account-middleware')
      Object.assign(ctx.data, isServer ? { ranOn: 'server', session: SESSION } : { ranOn: 'browser' })
    },
    beforeEnter: guard('account', () => true),
    loader: async () => (ran.push('account-loader'), 'Ada'),
    children: [{ path: 'orders', component: Orders }],
  },
  { path: '/lazy', component: lazy(() => Promise.resolve({ default: page('lazy') })), beforeEnter: guard('lazy', () => true) },
  { path: '/open', component: page('open') },
]

/** The app's root layout: `@pyreon/zero` takes it as `layout`. */
export const Shell = (props: { children?: VNodeChild }): VNodeChild => h('main', null, props.children)

export const App: ComponentFn = () => h(Shell, null, h(RouterView, null))

export type Answer = { status: number; html: string; blob?: Record<string, unknown> | undefined }

/** The server's answers, by mode and path. */
export const SERVER: Record<'string' | 'stream', Record<string, Answer>> = {
  "string": {
    "/sync": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"sync\"><input id=\"sync-q\" /><p>sync</p></section></div></main>"
    },
    "/async": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"async\"><input id=\"async-q\" /><p>async</p></section></div></main>"
    },
    "/deny": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"deny\"><input id=\"deny-q\" /><p>deny</p></section></div></main>"
    },
    "/deny-both": {
      "status": 403,
      "html": "<main><div data-pyreon-router-view></div></main>"
    },
    "/deny-async": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"denyAsync\"><input id=\"denyAsync-q\" /><p>denyAsync</p></section></div></main>"
    },
    "/redirect": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"redirect\"><input id=\"redirect-q\" /><p>redirect</p></section></div></main>"
    },
    "/throws": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"throws\"><input id=\"throws-q\" /><p>throws</p></section></div></main>"
    },
    "/never": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"never\"><input id=\"never-q\" /><p>never</p></section></div></main>"
    },
    "/slow-deny": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"slowDeny\"><input id=\"slowDeny-q\" /><p>slowDeny</p></section></div></main>"
    },
    "/validate-fails": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"validateFails\"><input id=\"validateFails-q\" /><p>validateFails</p></section></div></main>"
    },
    "/nested/inner": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><div id=\"nested\"><div data-pyreon-router-view><section id=\"inner\"><input id=\"inner-q\" /><p>inner</p></section></div></div></div></main>"
    },
    "/loaded": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"loaded\"><input id=\"loaded-q\" /><p>from the loader</p></section></div></main>",
      "blob": {
        "/loaded": "from the loader"
      }
    },
    "/account/orders": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><div id=\"account\"><b>Ada</b><div data-pyreon-router-view><section id=\"orders\"><input id=\"orders-q\" /></section></div></div></div></main>",
      "blob": {
        "/account": "Ada"
      }
    },
    "/lazy": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"lazy\"><input id=\"lazy-q\" /><p>lazy</p></section></div></main>"
    },
    "/open": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"open\"><input id=\"open-q\" /><p>open</p></section></div></main>"
    }
  },
  "stream": {
    "/sync": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"sync\"><input id=\"sync-q\" /><p>sync</p></section></div></main>"
    },
    "/async": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"async\"><input id=\"async-q\" /><p>async</p></section></div></main>"
    },
    "/deny": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"deny\"><input id=\"deny-q\" /><p>deny</p></section></div></main>"
    },
    "/deny-both": {
      "status": 403,
      "html": "<main><div data-pyreon-router-view></div></main>"
    },
    "/deny-async": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"denyAsync\"><input id=\"denyAsync-q\" /><p>denyAsync</p></section></div></main>"
    },
    "/redirect": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"redirect\"><input id=\"redirect-q\" /><p>redirect</p></section></div></main>"
    },
    "/throws": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"throws\"><input id=\"throws-q\" /><p>throws</p></section></div></main>"
    },
    "/never": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"never\"><input id=\"never-q\" /><p>never</p></section></div></main>"
    },
    "/slow-deny": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"slowDeny\"><input id=\"slowDeny-q\" /><p>slowDeny</p></section></div></main>"
    },
    "/validate-fails": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"validateFails\"><input id=\"validateFails-q\" /><p>validateFails</p></section></div></main>"
    },
    "/nested/inner": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><div id=\"nested\"><div data-pyreon-router-view><section id=\"inner\"><input id=\"inner-q\" /><p>inner</p></section></div></div></div></main>"
    },
    "/loaded": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"loaded\"><input id=\"loaded-q\" /><p>from the loader</p></section></div></main>",
      "blob": {
        "/loaded": "from the loader"
      }
    },
    "/account/orders": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><div id=\"account\"><b>Ada</b><div data-pyreon-router-view><section id=\"orders\"><input id=\"orders-q\" /></section></div></div></div></main>",
      "blob": {
        "/account": "Ada"
      }
    },
    "/lazy": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"lazy\"><input id=\"lazy-q\" /><p>lazy</p></section></div></main>"
    },
    "/open": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"open\"><input id=\"open-q\" /><p>open</p></section></div></main>"
    }
  }
}
