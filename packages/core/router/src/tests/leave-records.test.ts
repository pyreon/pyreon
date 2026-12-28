/** Which records a navigation leaves (#5372): their `beforeLeave` runs, parent first, and no other one. */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { RouterProvider, RouterView } from '../components'
import { createRouter, onBeforeRouteLeave } from '../router'
import type { RouteRecord, RouterInstance } from '../types'

const Page = () => null

/** Two levels with a param each, and a page that has two addresses. */
function routes(asked: string[]): RouteRecord[] {
  const record = (name: string, path: string, children?: RouteRecord[], more: Partial<RouteRecord> = {}): RouteRecord =>
    ({ path, component: Page, beforeLeave: () => void asked.push(name), ...(children && { children }), ...more })

  return [
    record('home', '/'),
    record('app', '/app', [
      record('teams', 'teams'),
      record('team', 'teams/:team', [
        record('board', 'board'),
        // As the file routes of zero write it: the whole path.
        record('member', '/app/teams/:team/members/:member'),
        record('files', 'files/:path*'),
      ]),
    ]),
    record('user', '/users/:id', [record('user.edit', 'edit')], { alias: ['/people/:who'] }),
    record('list', '/list/:page?'),
  ]
}

async function open(url: string) {
  const asked: string[] = []
  const router = createRouter({ routes: routes(asked), url, mode: 'memory' })
  await router.isReady()

  return { router, asked }
}

describe('beforeLeave', () => {
  test.each<[why: string, from: string, to: string, left: string[]]>([
    ['another page: every record of this one', '/app/teams/1/board', '/', ['app', 'team', 'board']],
    ['another page in the same layouts: the page only', '/app/teams/1/board', '/app/teams/1/members/7', ['board']],
    ['a page beside the inner layout', '/app/teams/1/board', '/app/teams', ['team', 'board']],
    ['into a layout from the page beside it', '/app/teams', '/app/teams/1/board', ['teams']],
    ['the page’s own param', '/app/teams/1/members/7', '/app/teams/1/members/8', ['member']],
    ['a layout’s own param: it, and the page in it', '/app/teams/1/board', '/app/teams/2/board', ['team', 'board']],
    ['the same with a page that spells the whole path', '/app/teams/1/members/7', '/app/teams/2/members/7', ['team', 'member']],
    ['a param of many segments', '/app/teams/1/files/a/b', '/app/teams/1/files/a/c', ['files']],
    ['a param of its own that goes', '/list/2', '/list', ['list']],
    ['a user after another one', '/users/1', '/users/2', ['user']],
    ['the same page at its other address', '/users/1', '/people/1', ['user']],
    ['a user after another one at the other address', '/people/1', '/people/2', ['user']],
    ['only the query', '/app/teams/1/board?tab=a', '/app/teams/1/board?tab=b', []],
    ['only the hash', '/app/teams/1/board', '/app/teams/1/board#end', []],
    ['the page it is on', '/app/teams/1/board', '/app/teams/1/board', []],
  ])('%s', async (_why, from, to, left) => {
    const { router, asked } = await open(from)
    expect(await router.push(to)).toBe('committed')
    expect(asked).toEqual(left)
  })

  test('Back leaves by the same rule', async () => {
    const { router, asked } = await open('/app/teams/1/board')
    await router.push('/app/teams/1/members/7')
    asked.length = 0
    router.back()
    await vi.waitFor(() => expect(router.currentRoute().path).toBe('/app/teams/1/board'))
    expect(asked).toEqual(['member'])
  })

  test('replace, and a redirect: each address that is tried is asked about', async () => {
    const asked: string[] = []
    const all = routes(asked)
    const router = createRouter({ routes: [...all, { path: '/old', component: Page, beforeEnter: () => '/app/teams/1/members/7' }], url: '/app/teams/1/board', mode: 'memory' })
    await router.isReady()
    await router.replace('/old')
    expect(router.currentRoute().path).toBe('/app/teams/1/members/7')
    // Out of everything to `/old`, then only out of the page.
    expect(asked).toEqual(['app', 'team', 'board', 'board'])
  })
})

describe('onBeforeRouteLeave', () => {
  let unmount: (() => void) | undefined
  afterEach(() => unmount?.())

  test.each<[why: string, to: string, asked: string[]]>([
    ['another page', '/other', ['page']],
    ['another param', '/users/2', ['page']],
    ['only the query', '/users/1?tab=b', []],
    ['only the hash', '/users/1#end', []],
  ])('%s', async (_why, to, expected) => {
    const asked: string[] = []
    const User = () => {
      onBeforeRouteLeave(() => void asked.push('page'))

      return h('p', null, 'user')
    }
    const router = createRouter({ routes: [{ path: '/users/:id', component: User }, { path: '/other', component: Page }], url: '/users/1' }) as RouterInstance
    const el = document.createElement('div')
    unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    await vi.waitFor(() => expect(el.textContent).toBe('user'))
    await router.push(to)
    expect(asked).toEqual(expected)
    router.destroy()
  })
})
