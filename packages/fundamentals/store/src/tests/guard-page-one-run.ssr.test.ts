// @vitest-environment node
/**
 * #5114 round 5: a denied navigation is ONE run. Every step runs once, the
 * denier included and never again, and the not-found page renders and sends
 * the store state as it stands at the denial: what a guard writes before it
 * denies is part of the page it denies to. One rule, pinned by the same
 * assertions for a route `beforeEnter`, a route middleware and a global guard
 * that write the store and then throw `notFound()`. Real stores, through
 * `@pyreon/server`'s `renderPage` (the one place a global guard reaches a
 * server render: `createRouter`'s `beforeEach`).
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { createRouter, notFound, type NavigationGuard, type RouteRecord, RouterView } from '@pyreon/router'
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'
import { renderPage } from '@pyreon/server'
import { afterEach, describe, expect, it } from 'vitest'
import { defineStore, resetAllStores } from '../index'

const useTrail = defineStore('guard-page-trail', () => ({ marks: signal<string[]>([]) }))
const mark = (name: string): void => useTrail().store.marks.update((m) => [...m, name])

const App: ComponentFn = () => h(RouterView, null)
const Page: ComponentFn = () => h('p', null, 'page')
const NotFound: ComponentFn = () => h('p', { id: 'nf' }, () => `marks=${useTrail().store.marks().join(',')}`)

afterEach(() => resetAllStores())

/** What the browser's transfer queue holds for `store` once the page's scripts ran. */
function storeStateOf(script: string): Record<string, Record<string, unknown>> {
  const self: Record<string, unknown> = {}
  const re = /<script[^>]*>([\s\S]*?)<\/script>/g
  for (let m = re.exec(script); m !== null; m = re.exec(script)) {
    // oxlint-disable-next-line no-new-func -- evaluating the page's own script, as the browser does
    if (m[1]!.includes('__PYREON_TRANSFER__')) new Function('self', 'document', m[1]!)(self, { currentScript: null })
  }
  const state: Record<string, Record<string, unknown>> = {}
  for (const entry of (self.__PYREON_TRANSFER__ as Array<{ k: string; v: Record<string, Record<string, unknown>> }>) ?? []) {
    if (entry.k === 'store') for (const id of Object.keys(entry.v)) state[id] = { ...state[id], ...entry.v[id] }
  }

  return state
}

interface Case {
  routes: RouteRecord[]
  beforeEach?: NavigationGuard[]
  /** Every step's write, in the order the steps ran: each once. */
  marks: string[]
}

const writesThenDenies = (name: string) => (): never => {
  mark(name)
  return notFound()
}

const cases: Record<string, Case> = {
  // The root's middleware and beforeEnter and a global guard approve; the
  // leaf's beforeEnter writes, then denies.
  "a route's beforeEnter": {
    routes: [
      {
        path: '/',
        component: () => h('div', null, h(RouterView, null)),
        notFoundComponent: NotFound,
        middleware: () => void mark('root.mw'),
        beforeEnter: () => (mark('root.enter'), true),
        children: [{ path: 'x', component: Page, beforeEnter: writesThenDenies('DENIER') }],
      },
    ],
    beforeEach: [() => (mark('g0'), true)],
    marks: ['root.mw', 'root.enter', 'DENIER', 'g0'],
  },
  // The same, the leaf's middleware writes, then denies (before any beforeEnter).
  "a route's middleware": {
    routes: [
      {
        path: '/',
        component: () => h('div', null, h(RouterView, null)),
        notFoundComponent: NotFound,
        middleware: () => void mark('root.mw'),
        beforeEnter: () => (mark('root.enter'), true),
        children: [{ path: 'x', component: Page, middleware: writesThenDenies('DENIER') }],
      },
    ],
    beforeEach: [() => (mark('g0'), true)],
    // The root's beforeEnter had not run: it runs once, for the page.
    marks: ['root.mw', 'DENIER', 'root.enter', 'g0'],
  },
  // A global guard writes, then denies; the ones before and after it approve.
  // (A layout-less not-found page: a global guard has no layout above it.)
  'a global guard': {
    routes: [
      { path: '/x', component: Page },
      { path: '/', component: Page, notFoundComponent: NotFound },
    ],
    beforeEach: [
      () => (mark('g0'), true),
      (to) => (to.path === '/x' && to.isNotFound !== true ? writesThenDenies('DENIER')() : true),
      () => (mark('g2'), true),
    ],
    marks: ['g0', 'DENIER', 'g2'],
  },
}

describe('a denied navigation is one run: each step once, the page in the state at the denial (server, real stores)', () => {
  for (const [denier, c] of Object.entries(cases)) {
    it(`${denier}: every step ran once; its write and the others' are rendered and sent`, async () => {
      const router = () =>
        createRouter({ routes: c.routes, url: '/x', mode: 'history', guardNotFound: guardNotFoundPages(), ...(c.beforeEach ? { beforeEach: c.beforeEach } : {}) })
      const result = await renderPage(App, router, '/x')
      if (result.kind !== 'html') throw new Error(`expected a page, got ${result.kind}`)
      expect(result.status).toBe(404)
      expect(result.appHtml).toContain(`marks=${c.marks.join(',')}<`)
      expect(storeStateOf(result.loaderScript)).toEqual({ 'guard-page-trail': { marks: c.marks } })
    })
  }
})
