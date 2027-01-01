/** What a loader does not find is shown in the layouts of its own page, in every render mode. */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { notFound, RouterView } from '@pyreon/router'
import { expect, it } from 'vitest'
import { createServer } from '../entry-server'

const page = (text: string) => () => h('h1', null, text)
const layout = (name: string) => () => h('section', { class: name }, h(RouterView, {}))

/** `(open)/admin/export.tsx` beside `(app)/admin/_layout.tsx`, as fs-router writes them. */
const routes = (loads: string[], key: 'loader' | 'serverLoader'): RouteRecord[] => [
  {
    path: '/',
    component: layout('site'),
    notFoundComponent: page('Nothing here'),
    children: [
      { path: '/admin/export', component: page('Export'), [key]: async () => notFound() },
      {
        path: '/admin',
        component: layout('admin'),
        notFoundComponent: page('Nothing in admin'),
        loader: async () => void loads.push('admin'),
        children: [{ path: '/admin', component: page('Admin'), notFoundComponent: page('Nothing in admin') }],
      },
    ],
  },
]

it.each([
  ['ssr', 'loader'],
  ['ssr', 'serverLoader'],
  ['isr', 'loader'],
  ['isr', 'serverLoader'],
] as const)('the page of the site, beside a folder with a layout (%s, %s)', async (mode, key) => {
  const loads: string[] = []
  const app = createServer({ routes: routes(loads, key), config: { mode, ssr: { mode: 'string' } } })
  const res = await app(new Request('http://localhost/admin/export'))
  const html = await res.text()

  expect(res.status).toBe(404)
  expect(html.match(/<section class="\w+">|<h1>[^<]*/g)).toEqual(['<section class="site">', '<h1>Nothing here'])
  expect(loads).toEqual([])
})
