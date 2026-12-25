/**
 * @vitest-environment happy-dom
 *
 * When `<Link>` is active: compared by whole path segments, never by string
 * prefix (zero's old link marked `/users` active on `/users-admin`).
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRouter, Link, RouterProvider } from '../index'

const Page = () => null
const routes = ['/', '/users', '/users/:id', '/users-admin', '/about'].map((path) => ({ path, component: Page }))

let host: HTMLElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => host.remove())

function linkAt(url: string, props: Record<string, unknown>, base?: string) {
  const router = createRouter({ routes, mode: 'memory', url, ...(base ? { base } : {}) })
  mount(h(RouterProvider, { router }, h(Link, { to: '/', ...props }, 'x')), host)

  return { router, a: query(host, 'a') }
}

describe('<Link> active state', () => {
  it.each([
    ['/users', '/users', 'router-link-active router-link-exact-active'],
    ['/users', '/users/1', 'router-link-active'],
    ['/users', '/users-admin', ''],
    ['/users-admin', '/users', ''],
    ['/users/', '/users/1', 'router-link-active'],
    ['/users?tab=a#top', '/users/1?tab=b', 'router-link-active'],
    ['/', '/', 'router-link-active router-link-exact-active'],
    ['/', '/users', ''],
  ])('a link to %s on %s has the classes "%s"', (to, at, classes) => {
    expect(linkAt(at, { to }).a.className).toBe(classes)
  })

  it('slashes at the end of an address do not count', () => {
    expect(linkAt('/users/1', { to: '/users//' }).a.className).toBe('router-link-active')
  })

  it('compares an address with a long run of slashes in linear time', () => {
    const start = performance.now()
    const { a } = linkAt('/users', { to: `/users/${'/'.repeat(100_000)}x` })
    expect(a.className).toBe('')
    // A few milliseconds; the limit leaves room for a busy machine.
    expect(performance.now() - start).toBeLessThan(3000)
  })

  it('exact limits the active class to the page itself', () => {
    const { a } = linkAt('/users/1', { to: '/users', exact: true })
    expect(a.className).toBe('')
  })

  it.each(['?page=2', '#top', 'https://example.com/users', '//example.com/users'])('%s has no page here, so it is never active', (to) => {
    expect(linkAt('/users', { to }).a.className).toBe('')
    host.replaceChildren()
    expect(linkAt('/', { to }).a.className).toBe('')
  })

  it('adds the active class to the own class, and follows a navigation', async () => {
    const { router, a } = linkAt('/users-admin', { to: '/users', class: 'nav', activeClass: 'on', exactActiveClass: 'here' })
    expect(a.className).toBe('nav')
    await router.push('/users/7')
    expect(a.className).toBe('nav on')
    await router.push('/users')
    expect(a.className).toBe('nav on here')
    expect(a.getAttribute('aria-current')).toBe('page')
  })
})
