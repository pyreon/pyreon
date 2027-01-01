/**
 * #5114: one app, rendered by the real server (`guard-not-found-page.test.ts`
 * checks the HTML and the loader-data blob below are exactly what
 * `createHandler` answers) and hydrated in real Chromium
 * (`guard-not-found-page.browser.test.ts`), where client navigations from
 * /home render a guard's not-found page in place. `renderToString` does not
 * run in the page, so the server's answer is pinned here.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { isServer } from '@pyreon/reactivity'
import { notFound, RouterView, useRouter } from '@pyreon/router'
import type { RouteRecord, Router } from '@pyreon/router'

/** What ran, by name: components and loaders. */
export const ran: string[] = []

const layout =
  (name: string): ComponentFn =>
  () => {
    ran.push(name)
    return h('div', { id: name }, h(RouterView, null))
  }

const page =
  (name: string): ComponentFn =>
  () => {
    ran.push(name)
    return h('p', { id: name }, name)
  }

const notFoundPage =
  (name: string): ComponentFn =>
  () => h('div', { id: name }, h('input', { id: `${name}-q` }), h('p', null, 'not found'))

/** Denies everywhere, or only in the browser (the server rendered the real page). */
let browserOnly = false

export function denyOnlyInBrowser(on: boolean): void {
  browserOnly = on
}

const deny = (): true => (browserOnly && isServer ? true : notFound())

/**
 * root layout (its not-found page) > /home, and a pathless group layout
 * (denies) > /dash; a /shop layout with its own not-found page > /shop/item
 * (denies); a /bare layout with no not-found page above /bare/x (denies).
 */
export const routes: RouteRecord[] = [
  {
    path: '/bare',
    component: layout('bare'),
    children: [{ path: 'x', component: page('x'), beforeEnter: deny }],
  },
  {
    path: '/',
    component: layout('root'),
    notFoundComponent: notFoundPage('root-nf'),
    loader: async () => (ran.push('root-loader'), 'R'),
    children: [
      { path: 'home', component: page('home') },
      {
        path: '/',
        component: layout('group'),
        loader: async () => (ran.push('group-loader'), 'G'),
        beforeEnter: deny,
        children: [{ path: 'dash', component: page('dash'), loader: async () => (ran.push('dash-loader'), 'D') }],
      },
      {
        path: 'shop',
        component: layout('shop'),
        notFoundComponent: notFoundPage('shop-nf'),
        children: [{ path: 'item', component: page('item'), beforeEnter: deny }],
      },
    ],
  },
]

const { notFoundComponent, ...rootWithoutPage } = routes[1]!

/** A root layout with a pathless group that has a not-found page of its own > /board. */
const team = (beforeEnter: () => boolean, root: object): RouteRecord[] => [
  {
    ...rootWithoutPage,
    ...root,
    children: [
      { path: '/', component: layout('team'), notFoundComponent: notFoundPage('team-nf'), beforeEnter, children: [{ path: 'board', component: page('board') }] },
    ],
  },
]

/** The group refuses its pages with `notFound()`. */
export const teamRoutes = team(deny, { notFoundComponent })

/** It says `false`, and only in the browser: the server drew its not-found page. */
export const teamInBrowser = team(() => isServer, { notFoundComponent })

/** The same, without a not-found page above the group. */
export const teamAlone = team(() => isServer, {})

/** The router the app runs on (the browser test navigates it). */
export let appRouter: Router | undefined

export const App: ComponentFn = () => {
  appRouter = useRouter()
  return h(RouterView, null)
}

/** The server's answers: the app's HTML and its loader-data blob. */
export const SERVER = {
  /** /dash, denied on both sides: the root layout's not-found page, inside it. */
  dash: {
    html: "<div data-pyreon-router-view><div id=\"root\"><div data-pyreon-router-view><div id=\"root-nf\"><input id=\"root-nf-q\" /><p>not found</p></div></div></div></div>",
    blob: {"__pyreonNotFound": "/", "/": "R"} as Record<string, unknown>,
  },
  /** /board and /unknown of `teamRoutes`: the page of the root layout, the second closest at `/`. */
  board: {
    html: "<div data-pyreon-router-view><div id=\"root\"><div data-pyreon-router-view><div id=\"root-nf\"><input id=\"root-nf-q\" /><p>not found</p></div></div></div></div>",
    blob: {"__pyreonNotFound": "/#1", "/": "R"} as Record<string, unknown>,
  },
  /** /unknown of `teamInBrowser` and `teamAlone`: the page of the group, inside it. */
  unknown: {
    html: "<div data-pyreon-router-view><div id=\"root\"><div data-pyreon-router-view><div id=\"team\"><div data-pyreon-router-view><div id=\"team-nf\"><input id=\"team-nf-q\" /><p>not found</p></div></div></div></div></div></div>",
    blob: {"/": "R"} as Record<string, unknown>,
  },
  /** /shop/item, denied: /shop's not-found page, inside /shop. */
  shopItem: {
    html: "<div data-pyreon-router-view><div id=\"root\"><div data-pyreon-router-view><div id=\"shop\"><div data-pyreon-router-view><div id=\"shop-nf\"><input id=\"shop-nf-q\" /><p>not found</p></div></div></div></div></div></div>",
    blob: {"__pyreonNotFound": "/shop", "/": "R"} as Record<string, unknown>,
  },
  /** /home: the page client navigations start from. */
  home: {
    html: "<div data-pyreon-router-view><div id=\"root\"><div data-pyreon-router-view><p id=\"home\">home</p></div></div></div>",
    blob: {"/": "R"} as Record<string, unknown>,
  },
  /** /dash, denied only in the browser: the server rendered the real page. */
  dashBrowserOnly: {
    html: "<div data-pyreon-router-view><div id=\"root\"><div data-pyreon-router-view><div id=\"group\"><div data-pyreon-router-view><p id=\"dash\">dash</p></div></div></div></div></div>",
    blob: {"/": "R", "/#1": "G", "dash": "D"} as Record<string, unknown>,
  },
}
