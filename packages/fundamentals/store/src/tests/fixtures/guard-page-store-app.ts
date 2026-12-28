/**
 * #5114 round 2: the app of `guard-page-store.ssr.test.ts` and
 * `guard-page-store.browser.test.ts`. The root layout reads a store its own
 * loader fills; `/s` is denied by a guard's `notFound()`, `/g` by a guard
 * that first writes the store (a field the root loader does not write). Both render the root's not-found page.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { notFound, type RouteRecord, RouterView } from '@pyreon/router'
import { defineStore } from '../../index'

export const useUser = defineStore('guard-page-user', () => ({ name: signal('anon'), note: signal('') }))

const Root: ComponentFn = () =>
  h('section', null, h('span', { id: 'who' }, () => `who=${useUser().store.name()}${useUser().store.note()}`), h(RouterView, null))

export const App: ComponentFn = () => h(RouterView, null)

export const routes: RouteRecord[] = [
  {
    path: '/',
    component: Root,
    loader: async () => {
      useUser().store.name.set('alice')
      return 'root'
    },
    notFoundComponent: () => h('p', { id: 'nf' }, 'not found'),
    children: [
      { path: 'ok', component: () => h('p', { id: 'ok' }, 'ok') },
      { path: 's', component: () => h('p', null, 'S'), beforeEnter: () => notFound() },
      {
        path: 'g',
        component: () => h('p', null, 'G'),
        beforeEnter: () => {
          useUser().store.note.set(' from-denying-guard')
          return notFound()
        },
      },
    ],
  },
]
