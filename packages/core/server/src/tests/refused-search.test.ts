// @vitest-environment node
//
// An address a route's `search` refuses is answered as an address without a
// route.
import { h } from '@pyreon/core'
import { defineSearch, type RouteRecord, RouterView, useLoaderData, useParams } from '@pyreon/router'
import { describe, expect, it, vi } from 'vitest'
import { createHandler } from '../handler'

const token = defineSearch((raw) => {
  if (!raw.token) throw new Error('no token')

  return { token: raw.token }
})

const guard = vi.fn()

const beforeEnter = (): string => {
  guard()

  return '/login'
}

const loader = vi.fn(async () => 'secret rows')
const admin: RouteRecord = { path: '/admin', component: () => h('p', null, 'control panel'), search: token, loader, beforeEnter }

const Missing = () => h('p', null, 'nothing here')
const Fallback = () => h('p', null, useLoaderData<string>())
const home: RouteRecord = { path: '/', component: () => h('p', null, 'home') }
const login: RouteRecord = { path: '/login', component: () => h('p', null, 'login') }

const tables: [string, RouteRecord[]][] = [
  ['only a catch-all route', [home, login, admin, { path: '*', component: Missing }]],
  ['a catch-all route with a loader', [home, login, admin, { path: '*', component: Fallback, loader: async () => 'its data' }]],
  ['a catch-all route with a parameter', [home, login, admin, { path: '/:rest*', component: () => h('p', null, useParams().rest), loader: async () => 'its data' }]],
  ['a `notFoundComponent`', [{ path: '/', component: RouterView, notFoundComponent: Missing, children: [login, admin] }]],
  ['a catch-all route and a `notFoundComponent`', [{ path: '/', component: RouterView, notFoundComponent: Missing, children: [login, admin] }, { path: '*', component: Fallback, loader: async () => 'its data' }]],
  ['no page for it at all', [home, login, admin]],
]

/** Everything an answer says. Both paths are of one length, and their names are taken out. */
async function answer(routes: RouteRecord[], path: string) {
  const handler = createHandler({ App: RouterView, routes })
  const res = await handler(new Request(`http://localhost${path}`))
  const headers = [...res.headers].filter(([name]) => name !== 'date')

  return { status: res.status, headers, body: (await res.text()).replaceAll(path.slice(1, 6), '<path>') }
}

describe.each(tables)('an app with %s', (_name, routes) => {
  it.each(['', '?page=2', '?token='])('answers `/admin%s` as it answers a path without a route', async (query) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    guard.mockClear()
    loader.mockClear()
    const refused = await answer(routes, `/admin${query}`)
    expect(refused).toEqual(await answer(routes, `/nadmi${query}`))
    expect(refused.body).not.toContain('control panel')
    expect(guard).not.toHaveBeenCalled()
    expect(loader).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  it('answers 404 unless a catch-all route takes it, as for every other path', async () => {
    const { status } = await answer(routes, '/admin')
    expect(status).toBe(routes.some(({ path }) => path.includes('*')) ? 200 : 404)
  })

  it('answers a good address with the guard', async () => {
    const res = await createHandler({ App: RouterView, routes })(new Request('http://localhost/admin?token=a'))
    expect([res.status, res.headers.get('location')]).toEqual([307, '/login'])
    expect(loader).not.toHaveBeenCalled()
  })
})
