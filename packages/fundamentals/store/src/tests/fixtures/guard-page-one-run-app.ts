/**
 * #5114 round 5, the reviewer's MF1 repro: the root middleware puts `user` in
 * its data and `who=alice` in a store; `/secret`'s beforeEnter writes
 * `who=DENIER`, then denies. `steps` lists every guard and middleware run in
 * this realm (the server process, or the browser), so a test can count them.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { notFound, type RouteRecord, type Router, RouterView, useMiddlewareData, useRouter } from '@pyreon/router'
import { defineStore } from '../../index'

export const useWho = defineStore('guard-page-who', () => ({ who: signal('anon') }))

/** Every guard and middleware run in this realm, by name. */
export const steps: string[] = []

const Root: ComponentFn = () => {
  const data = useMiddlewareData()

  return h(
    'section',
    null,
    h('span', { id: 'user' }, () => `user=${String(data().user ?? 'NONE')}`),
    h('span', { id: 'who' }, () => `who=${useWho().store.who()}`),
    h(RouterView, null),
  )
}

/** The router the app runs on (the browser test navigates it). */
export let appRouter: Router | undefined

export const App: ComponentFn = () => {
  appRouter = useRouter()
  return h(RouterView, null)
}

export const routes: RouteRecord[] = [
  {
    path: '/',
    component: Root,
    middleware: (ctx) => {
      steps.push('root.mw')
      ctx.data.user = 'alice-from-mw'
      useWho().store.who.set('alice')
    },
    beforeEnter: () => (steps.push('root.enter'), true),
    notFoundComponent: () => h('p', { id: 'nf' }, 'not found'),
    children: [
      { path: 'about', component: () => h('p', { id: 'about' }, 'about') },
      {
        path: 'secret',
        component: () => h('p', null, 'SECRET'),
        beforeEnter: () => {
          steps.push('DENIER')
          useWho().store.who.set('DENIER')
          return notFound()
        },
      },
    ],
  },
]
