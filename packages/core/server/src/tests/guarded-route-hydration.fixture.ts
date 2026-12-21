/**
 * #5262: one app whose routes have guards, rendered by the real server
 * (`guarded-route-hydration.test.ts` checks the HTML and loader-data blob
 * below are exactly what `createHandler` answers, in string and stream mode)
 * and hydrated in real Chromium (`guarded-route-hydration.browser.test.ts`).
 * `renderToString` does not run in the page, so the server's answers are
 * pinned here. Regenerate with
 * `bun packages/core/server/src/tests/guarded-route-hydration.generate.ts`.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { isServer } from '@pyreon/reactivity'
import { lazy, RouterView, useLoaderData } from '@pyreon/router'
import type { RouteRecord } from '@pyreon/router'

/** What ran, by name: components, guards and loaders. */
export const ran: string[] = []

const page =
  (name: string): ComponentFn =>
  () => {
    ran.push(name)
    return h('section', { id: name }, h('input', { id: `${name}-q` }), h('p', null, name))
  }

const layout =
  (name: string): ComponentFn =>
  () => {
    ran.push(name)
    return h('div', { id: name }, h(RouterView, null))
  }

const guard =
  (name: string, decide: () => boolean | string | Promise<boolean>) =>
  (): boolean | string | Promise<boolean> => {
    ran.push(`${name}-guard`)
    return decide()
  }

const Loaded: ComponentFn = () => {
  ran.push('loaded')
  const data = useLoaderData<string>()
  return h('section', { id: 'loaded' }, h('input', { id: 'loaded-q' }), h('p', null, data))
}

export const routes: RouteRecord[] = [
  { path: '/sync', component: page('sync'), beforeEnter: guard('sync', () => true) },
  {
    path: '/async',
    component: page('async'),
    beforeEnter: guard('async', () => new Promise<boolean>((r) => setTimeout(() => r(true), 50))),
  },
  // Approved on the server, refused in the browser.
  { path: '/redirect', component: page('redirect'), beforeEnter: guard('redirect', () => (isServer ? true : '/login')) },
  { path: '/deny', component: page('deny'), beforeEnter: guard('deny', () => isServer) },
  {
    path: '/throws',
    component: page('throws'),
    beforeEnter: guard('throws', () => {
      if (isServer) return true
      throw new Error('browser guard failed')
    }),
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
    loader: async () => (ran.push('loaded-loader'), 'from the loader'),
  },
  { path: '/lazy', component: lazy(() => Promise.resolve({ default: page('lazy') })), beforeEnter: guard('lazy', () => true) },
  { path: '/open', component: page('open') },
]

export const App: ComponentFn = () => h('main', null, h(RouterView, null))

export type Answer = { status: number; html: string; blob?: Record<string, unknown> | undefined }

/** The server's answers, by mode and path. */
export const SERVER: Record<'string' | 'stream', Record<string, Answer>> = {
  "string": {
    "/sync": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"sync\"><input id=\"sync-q\" /><p>sync</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/async": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"async\"><input id=\"async-q\" /><p>async</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/redirect": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"redirect\"><input id=\"redirect-q\" /><p>redirect</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/deny": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"deny\"><input id=\"deny-q\" /><p>deny</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/throws": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"throws\"><input id=\"throws-q\" /><p>throws</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/nested/inner": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><div id=\"nested\"><div data-pyreon-router-view><section id=\"inner\"><input id=\"inner-q\" /><p>inner</p></section></div></div></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/loaded": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"loaded\"><input id=\"loaded-q\" /><p>from the loader</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true,
        "/loaded": "from the loader"
      }
    },
    "/lazy": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"lazy\"><input id=\"lazy-q\" /><p>lazy</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/open": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"open\"><input id=\"open-q\" /><p>open</p></section></div></main>"
    }
  },
  "stream": {
    "/sync": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"sync\"><input id=\"sync-q\" /><p>sync</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/async": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"async\"><input id=\"async-q\" /><p>async</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/redirect": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"redirect\"><input id=\"redirect-q\" /><p>redirect</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/deny": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"deny\"><input id=\"deny-q\" /><p>deny</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/throws": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"throws\"><input id=\"throws-q\" /><p>throws</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/nested/inner": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><div id=\"nested\"><div data-pyreon-router-view><section id=\"inner\"><input id=\"inner-q\" /><p>inner</p></section></div></div></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/loaded": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"loaded\"><input id=\"loaded-q\" /><p>from the loader</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true,
        "/loaded": "from the loader"
      }
    },
    "/lazy": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"lazy\"><input id=\"lazy-q\" /><p>lazy</p></section></div></main>",
      "blob": {
        "__pyreonApproved": true
      }
    },
    "/open": {
      "status": 200,
      "html": "<main><div data-pyreon-router-view><section id=\"open\"><input id=\"open-q\" /><p>open</p></section></div></main>"
    }
  }
}
